from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser
from rest_framework import status
from django.http import JsonResponse, HttpResponse
from .utils import summarize_standup_conversation, save_standup_data
import openai, tempfile, os, base64
from dotenv import load_dotenv
from datetime import datetime, timedelta
from .serializers import ProjectSerializer, ProjectNameOnlySerializer
from .models import Project, Employee, StandupEntry
import pandas as pd
from django.utils.timezone import localtime
from django.core.files import File
from django.utils.timezone import now
from io import BytesIO
from openpyxl import load_workbook
import os
import json
import requests
import logging
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods
from django.conf import settings
import uuid
from django.core.cache import cache


class EndConversationView(APIView):
    def post(self, request):
        try:
            conversation = request.data.get('conversation', [])
            print(conversation,"<--- conversation data")
            project_id = request.data.get('project_id')

            if not project_id:
                return Response({"error": "project_id is required"}, status=400)

            # Fetch the project
            try:
                project = Project.objects.prefetch_related('employees').get(project_id=project_id)
            except Project.DoesNotExist:
                return Response({"error": "Project not found"}, status=404)

            # Call GPT to summarize
            standup_data = summarize_standup_conversation(conversation)

            # Enrich each entry with project/employee info
            for entry in standup_data:
                entry["project_name"] = project.project_name

                emp = next(
                    (e for e in project.employees.all()
                     if e.employee_name.lower() == entry["name"].lower()),
                    None)
                entry["employee_id"] = emp.employee_id if emp else "Not specified"

            # ✅ Determine Excel file path
            excel_dir = os.path.join(settings.MEDIA_ROOT, "project_excels")
            os.makedirs(excel_dir, exist_ok=True)
            excel_filename = f"standup_{project.project_id}.xlsx"
            excel_path = os.path.join(excel_dir, excel_filename)

            if not project.excel_file or not os.path.exists(project.excel_file.path):
                excel_buffer = BytesIO()
                save_standup_data(standup_data, excel_buffer)  # Modified to accept file-like objects
                excel_buffer.seek(0)

                # Save to FileField
                project.excel_file.save(excel_filename, File(excel_buffer))
                project.save()
                excel_path = project.excel_file.path
            else:
                # Use existing file path for appending
                excel_path = project.excel_file.path
                save_standup_data(standup_data, excel_path)

            # ✅ Save entries to DB
            for entry in standup_data:
                employee = next(
                    (e for e in project.employees.all()
                     if e.employee_name.lower() == entry["name"].lower()),
                    None)

                StandupEntry.objects.create(
                    project=project,
                    employee=employee,
                    completed_yesterday=entry.get("completed_yesterday", "Not specified"),
                    plan_today=entry.get("plan_today", "Not specified"),
                    blockers=entry.get("blockers", "None"),
                    summary=entry.get("summary", "")
                )

            return Response({
                "message": "Standup meeting saved successfully",
                "data": standup_data
            })

        except Exception as e:
            return Response({"error": str(e)}, status=500)


class ProjectAPIView(APIView):

    def get(self, request):
        project_id = request.query_params.get('project_id')
        email = request.query_params.get('email')

        if project_id:
            try:
                project = Project.objects.prefetch_related('employees').get(
                    project_id=project_id)
                serializer = ProjectSerializer(project)
                return Response(serializer.data)
            except Project.DoesNotExist:
                return Response({"error": "Project not found."},
                                status=status.HTTP_404_NOT_FOUND)
        else:
            # Filter projects by employee email if provided
            if email:
                try:
                    employee = Employee.objects.get(email=email)
                    projects = Project.objects.filter(employees=employee)
                    if not projects.exists():
                        return Response({"error": "No projects found for this email."},
                                        status=status.HTTP_404_NOT_FOUND)
                except Employee.DoesNotExist:
                    return Response({"error": "Employee with this email not found."},
                                    status=status.HTTP_404_NOT_FOUND)
            else:
                # Return all projects if no email filter
                projects = Project.objects.all()
            
            serializer = ProjectNameOnlySerializer(projects, many=True)
            return Response(serializer.data)


class EmployeeLastStandupView(APIView):

    def get(self, request):
        employee_id = request.query_params.get("employee_id")
        if not employee_id:
            return JsonResponse({"error": "employee_id is required"}, status=400)

        try:
            # Find the matching employee
            try:
                employee = Employee.objects.get(employee_id=employee_id)
            except Employee.DoesNotExist:
                return JsonResponse({"error": f"Employee ID {employee_id} not found"}, status=404)

            # Compute "yesterday" (same timezone)
            today = localtime(now()).date()
            yesterday = today - timedelta(days=1)

            # Find standup entries from that day
            standup_entry = (
                StandupEntry.objects
                .filter(employee=employee)
                .filter(date__date=yesterday)
                .order_by("-date")
                .select_related("project")
                .first()
            )

            if not standup_entry:
                return JsonResponse({
                    "message": f"No standup entry found for employee {employee_id} on {yesterday}"
                }, status=404)

            # Build response matching the Excel structure
            response_data = {
                "Date": localtime(standup_entry.date).strftime("%Y-%m-%d %H:%M:%S") if standup_entry.date else None,
                "Project Name": standup_entry.project.project_name if standup_entry.project else "Not specified",
                "Name": employee.employee_name or "Not specified",
                "Employee ID": employee.employee_id or "Not specified",
                "Completed Yesterday": standup_entry.completed_yesterday or "Not specified",
                "Plan Today": standup_entry.plan_today or "Not specified",
                "Blockers": standup_entry.blockers or "None",
                "Summary": standup_entry.summary or ""
            }

            return JsonResponse({"data": response_data})

        except Exception as e:
            return JsonResponse({"error": f"Failed to retrieve data: {str(e)}"}, status=500)
        


logger = logging.getLogger(__name__)

OPENAI_REALTIME_URL = "https://api.openai.com/v1/realtime"


@csrf_exempt
@require_http_methods(["POST"])
def webrtc_signal(request):
    """WebRTC signaling endpoint that proxies to OpenAI Realtime API"""
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)

    api_key = getattr(settings, 'OPENAI_API_KEY',
                      os.environ.get('OPENAI_API_KEY'))
    if not api_key:
        logger.error("OpenAI API key not configured")
        return JsonResponse({'error': 'OpenAI API key not configured'},
                            status=500)

    try:
        request_data = json.loads(request.body.decode('utf-8'))
        sdp_offer = request_data.get('sdp')
        session_params = request_data.get('session_params', {})

        if not sdp_offer:
            logger.error("SDP offer not provided in request body")
            return JsonResponse(
                {'error': 'SDP offer not provided in request body'},
                status=400)

        model = session_params.get('model',
                                   'gpt-4o-realtime-preview-2024-12-17')
        api_url = f"{OPENAI_REALTIME_URL}?model={model}"

        logger.info(f"Making request to OpenAI API: {api_url}")

        response = requests.post(api_url,
                                 headers={
                                     'Authorization': f'Bearer {api_key}',
                                     'Content-Type': 'application/sdp',
                                     'OpenAI-Beta': 'realtime=v1'
                                 },
                                 data=sdp_offer,
                                 timeout=30)

        response.raise_for_status()
        sdp_answer = response.text

        return JsonResponse({
            'sdp': sdp_answer,
            'session_data': session_params
        })

    except requests.exceptions.HTTPError as http_err:
        error_content = "Unknown error"
        try:
            error_content = http_err.response.json(
            ) if http_err.response else str(http_err)
        except json.JSONDecodeError:
            error_content = http_err.response.text if http_err.response else str(
                http_err)
        logger.error(f"OpenAI API HTTP error: {http_err} - {error_content}")
        return JsonResponse(
            {
                'error': 'OpenAI API error',
                'details': error_content
            },
            status=(http_err.response.status_code
                    if http_err.response else 500))
    except Exception as e:
        logger.error(f"Server error in webrtc_signal: {str(e)}", exc_info=True)
        return JsonResponse({
            'error': 'Server error',
            'details': str(e)
        },
                            status=500)



EXCEL_FILE = "standup_meetings.xlsx"


class DownloadExcelView(APIView):
    def get(self, request):
        project_id = request.query_params.get('project_id')

        if not project_id:
            return Response({"error": "project_id query parameter is required"}, status=400)

        try:
            project = Project.objects.get(project_id=project_id)

            if not project.excel_file or not os.path.exists(project.excel_file.path):
                return Response({"error": "Excel file not found for this project"}, status=404)

            with open(project.excel_file.path, 'rb') as excel_file:
                response = HttpResponse(
                    excel_file.read(),
                    content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                )
                filename = os.path.basename(project.excel_file.name)
                response['Content-Disposition'] = f'attachment; filename="{filename}"'
                response['Content-Length'] = os.path.getsize(project.excel_file.path)
                return response

        except Project.DoesNotExist:
            return Response({"error": "Project not found"}, status=404)
        except Exception as e:
            return Response({"error": f"Failed to download Excel file: {str(e)}"}, status=500)


# WebRTC Bridge for Chrome Extension <-> Web App Communication
logger = logging.getLogger(__name__)

# In-memory store for WebRTC signaling (use Redis in production)
webrtc_sessions = {}

@csrf_exempt
@require_http_methods(["POST", "OPTIONS"])
def extension_webrtc_bridge(request):
    """WebRTC signaling bridge between Chrome extension and web app"""
    
    # Handle CORS preflight
    if request.method == 'OPTIONS':
        response = JsonResponse({})
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
        response['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Extension-Id'
        return response
    
    try:
        data = json.loads(request.body.decode('utf-8'))
        sdp = data.get('sdp')
        sdp_type = data.get('type')  # 'offer' or 'answer'
        source = data.get('source')  # 'extension' or 'webapp'
        session_id = data.get('session_id') or str(uuid.uuid4())
        
        logger.info(f"WebRTC Bridge - Received {sdp_type} from {source}, session: {session_id}")
        
        if not sdp or not sdp_type or not source:
            return JsonResponse({
                'error': 'Missing required fields: sdp, type, source'
            }, status=400)
        
        # Store the signaling data
        if session_id not in webrtc_sessions:
            webrtc_sessions[session_id] = {}
            logger.info(f"Created new session: {session_id}")
        
        webrtc_sessions[session_id][f'{source}_{sdp_type}'] = {
            'sdp': sdp,
            'type': sdp_type,
            'timestamp': now().isoformat()
        }
        
        logger.info(f"Stored {source}_{sdp_type} for session {session_id}. Session now has: {list(webrtc_sessions[session_id].keys())}")
        
        # If this is an offer from extension, create a response for web app to pick up
        if source == 'extension' and sdp_type == 'offer':
            return JsonResponse({
                'success': True,
                'session_id': session_id,
                'message': 'Offer stored, waiting for web app to connect'
            })
        
        # If this is an answer from web app, return it to extension
        elif source == 'webapp' and sdp_type == 'answer':
            return JsonResponse({
                'success': True,
                'session_id': session_id,
                'message': 'Answer stored for extension pickup'
            })
        
        return JsonResponse({
            'success': True,
            'session_id': session_id,
            'stored_data': webrtc_sessions[session_id]
        })
        
    except json.JSONDecodeError:
        return JsonResponse({'error': 'Invalid JSON data'}, status=400)
    except Exception as e:
        logger.error(f"WebRTC Bridge error: {str(e)}", exc_info=True)
        return JsonResponse({
            'error': 'Server error',
            'details': str(e)
        }, status=500)


@csrf_exempt  
@require_http_methods(["GET", "OPTIONS"])
def get_webrtc_session(request):
    """Get WebRTC session data for web app"""
    
    # Handle CORS preflight
    if request.method == 'OPTIONS':
        response = JsonResponse({})
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'GET, OPTIONS'
        response['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
        return response
    
    try:
        session_id = request.GET.get('session_id')
        source = request.GET.get('source', 'webapp')
        
        # Web app looking for any available extension offers
        if source == 'webapp' and not session_id:
            logger.info(f"WebApp looking for extension offers. Available sessions: {list(webrtc_sessions.keys())}")
            
            # Look for any session with an extension offer that hasn't been claimed
            for sid, session_data in webrtc_sessions.items():
                logger.info(f"Checking session {sid}: {list(session_data.keys())}")
                offer_data = session_data.get('extension_offer')
                if offer_data and not session_data.get('webapp_claimed', False):
                    # Mark this session as claimed by webapp
                    webrtc_sessions[sid]['webapp_claimed'] = True
                    logger.info(f"WebApp claimed session {sid} with offer")
                    return JsonResponse({
                        'success': True,
                        'sdp': offer_data['sdp'],
                        'type': offer_data['type'],
                        'session_id': sid
                    })
            
            # No available offers found
            logger.info("No extension offers available for webapp")
            return JsonResponse({
                'success': False,
                'message': 'No extension offers available'
            }, status=404)
        
        if not session_id:
            return JsonResponse({'error': 'session_id parameter required'}, status=400)
        
        if session_id not in webrtc_sessions:
            return JsonResponse({'error': 'Session not found'}, status=404)
        
        session_data = webrtc_sessions[session_id]
        
        # Web app looking for specific extension offer
        if source == 'webapp':
            offer_data = session_data.get('extension_offer')
            if offer_data:
                return JsonResponse({
                    'success': True,
                    'sdp': offer_data['sdp'],
                    'type': offer_data['type'],
                    'session_id': session_id
                })
            else:
                return JsonResponse({
                    'success': False,
                    'message': 'No extension offer available yet'
                }, status=404)
        
        # Extension looking for webapp answer  
        elif source == 'extension':
            answer_data = session_data.get('webapp_answer')
            if answer_data:
                return JsonResponse({
                    'success': True,
                    'sdp': answer_data['sdp'],
                    'type': answer_data['type'],
                    'session_id': session_id
                })
            else:
                return JsonResponse({
                    'success': False,
                    'message': 'No webapp answer available yet'
                }, status=404)
        
        return JsonResponse({'error': 'Invalid source parameter'}, status=400)
        
    except Exception as e:
        logger.error(f"Get WebRTC session error: {str(e)}", exc_info=True)
        return JsonResponse({
            'error': 'Server error',
            'details': str(e)
        }, status=500)


@csrf_exempt
@require_http_methods(["POST", "OPTIONS"])
def extension_audio_status(request):
    """Endpoint for extension to notify about audio stream status"""
    
    # Handle CORS preflight
    if request.method == 'OPTIONS':
        response = JsonResponse({})
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
        response['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
        return response
    
    try:
        data = json.loads(request.body.decode('utf-8'))
        session_id = data.get('session_id')
        status = data.get('status')  # 'connected', 'disconnected', 'streaming'
        audio_info = data.get('audio_info', {})
        
        logger.info(f"Extension audio status: {status} for session {session_id}")
        
        # Store status for web app to query
        cache.set(f'audio_status_{session_id}', {
            'status': status,
            'audio_info': audio_info,
            'timestamp': now().isoformat()
        }, timeout=300)  # 5 minutes
        
        return JsonResponse({
            'success': True,
            'message': f'Status {status} recorded for session {session_id}'
        })
        
    except Exception as e:
        logger.error(f"Extension audio status error: {str(e)}", exc_info=True)
        return JsonResponse({
            'error': 'Server error',
            'details': str(e)
        }, status=500)


