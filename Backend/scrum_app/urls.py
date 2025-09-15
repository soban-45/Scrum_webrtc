from django.urls import path
from .views import (
    EndConversationView, ProjectAPIView, EmployeeLastStandupView, 
    webrtc_signal, DownloadExcelView, extension_webrtc_bridge,
    get_webrtc_session, extension_audio_status
)

urlpatterns = [
    path("end/", EndConversationView.as_view()),
    path('projects/', ProjectAPIView.as_view(), name='project-list'),
    path('employee-last-standup/',
         EmployeeLastStandupView.as_view(),
         name='employee-last-standup'),
    path('webrtc-signal/', webrtc_signal, name='webrtc-signal'),
    path('download-excel/', DownloadExcelView.as_view(), name='download-excel'),
    
    # WebRTC Bridge endpoints for Chrome Extension
    path('extension-webrtc-bridge/', extension_webrtc_bridge, name='extension-webrtc-bridge'),
    path('get-webrtc-session/', get_webrtc_session, name='get-webrtc-session'),
    path('extension-audio-status/', extension_audio_status, name='extension-audio-status'),
]
