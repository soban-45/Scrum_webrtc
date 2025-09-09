import os
import sys
import time
from playwright.sync_api import sync_playwright
from dotenv import load_dotenv

load_dotenv()

BOT_EMAIL = os.getenv("BOT_EMAIL")
BOT_PASSWORD = os.getenv("BOT_PASSWORD")
MEET_URL = sys.argv[1] if len(sys.argv) > 1 else None
BRIDGE_SESSION_ID = sys.argv[2] if len(sys.argv) > 2 else None
BACKEND_BASE = os.getenv("BACKEND_BASE", "http://127.0.0.1:8000")

def join_meet_auto(meet_url):
    with sync_playwright() as p:
        # 🚀 Disable mic & camera
        browser = p.chromium.launch(
            headless=False,

        )

        # deny default camera & mic permissions for meet.google.com
        context = browser.new_context(
            permissions=["microphone"]  # allow microphone (we will override)
        )
        page = context.new_page()

        # --- Google Login ---
        page.goto("https://accounts.google.com/")
        page.fill('input[type="email"]', BOT_EMAIL)
        page.click('#identifierNext')
        page.wait_for_timeout(2000)

        page.fill('input[type="password"]', BOT_PASSWORD)
        page.click('#passwordNext')
        page.wait_for_timeout(5000)

        # --- Go to Meet URL ---
        page.goto(meet_url)
        
        page.wait_for_timeout(5000)

        try:
            page.wait_for_selector('text="Continue without microphone and camera"', timeout=5000)
            page.click('text="Continue without microphone and camera"')
            print("✅ Chose 'Continue without microphone and camera'")
        except:
            print("ℹ️ No mic/camera popup appeared")

        # 🔇 We'll override microphone with AI audio via WebRTC bridge
        print("✅ Preparing to override microphone with AI audio stream via bridge.")

        if BRIDGE_SESSION_ID:
            # Inject script to build a peer connection, pull offer from backend,
            # create answer, and route remote audio as the page's microphone
            bridge_script = f"""
            (async () => {{
              try {{
                console.log('[BotBridge] Initializing bridge with session {BRIDGE_SESSION_ID}');
                const pc = new RTCPeerConnection({{
                  iceServers: [
                    {{ urls: 'stun:stun.l.google.com:19302' }},
                    {{ urls: 'stun:stun1.l.google.com:19302' }},
                    {{ urls: 'stun:stun2.l.google.com:19302' }},
                  ],
                  iceCandidatePoolSize: 10,
                }});

                // Fetch offer from backend (produced by extension)
                let offerSdp = null;
                for (let i = 0; i < 120; i++) {{
                  const res = await fetch('{BACKEND_BASE}/bridge/offer/?session_id={BRIDGE_SESSION_ID}');
                  const data = await res.json();
                  if (data && data.sdp) {{
                    offerSdp = data.sdp;
                    break;
                  }}
                  await new Promise(r => setTimeout(r, 500));
                }}
                if (!offerSdp) {{
                  console.warn('[BotBridge] No offer received within timeout');
                  return;
                }}
                await pc.setRemoteDescription({{ type: 'offer', sdp: offerSdp }});

                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);

                await fetch('{BACKEND_BASE}/bridge/answer/', {{
                  method: 'POST',
                  headers: {{ 'Content-Type': 'application/json' }},
                  body: JSON.stringify({{ session_id: '{BRIDGE_SESSION_ID}', sdp: answer.sdp }})
                }});

                // When AI audio arrives, feed it into a MediaStream and expose via getUserMedia override
                const inboundStream = new MediaStream();
                pc.ontrack = (event) => {{
                  console.log('[BotBridge] Received AI audio track');
                  inboundStream.addTrack(event.track);
                }};

                // Override getUserMedia for microphone requests
                const originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
                navigator.mediaDevices.getUserMedia = async (constraints) => {{
                  if (constraints && constraints.audio) {{
                    console.log('[BotBridge] getUserMedia(audio) intercepted; returning AI audio stream');
                    // Ensure at least one audio track is present
                    if (inboundStream.getAudioTracks().length === 0) {{
                      // Wait briefly for track if not yet attached
                      for (let i = 0; i < 40; i++) {{
                        if (inboundStream.getAudioTracks().length > 0) break;
                        await new Promise(r => setTimeout(r, 250));
                      }}
                    }}
                    if (inboundStream.getAudioTracks().length > 0) {{
                      return inboundStream;
                    }}
                    console.warn('[BotBridge] No AI audio track available; falling back to original getUserMedia');
                  }}
                  return originalGetUserMedia(constraints);
                }};

                console.log('[BotBridge] Microphone override installed');
              }} catch (e) {{
                console.error('[BotBridge] Error:', e);
              }}
            }})();
            """
            # Ensure the override runs now on the current Meet page
            page.add_init_script(bridge_script)
            page.evaluate(bridge_script)
        else:
            print("⚠️ No BRIDGE_SESSION_ID provided; bot mic override will not be active.")

        # --- Auto request to join ---
        join_buttons = [
            'text="Ask to join"',
            'text="Join now"',
            'button:has-text("Join")',
            'button:has-text("Ask to join")'
        ]
        clicked = False
        for btn in join_buttons:
            try:
                page.click(btn, timeout=5000)
                print(f"✅ Bot clicked: {btn}")
                clicked = True
                break
            except:
                continue

        if not clicked:
            print("⚠️ Could not find join button, might be auto-joined already")

        print("✅ Bot is now waiting for host to admit...")

        # --- Keep bot alive until meeting ends ---
        # Periodically try to ensure microphone is ON so others hear AI
        while True:
            try:
                # If a button exists to "Turn on microphone", click it
                btn = page.query_selector('button[aria-label="Turn on microphone"]')
                if btn:
                    btn.click()
                    print("🎤 Ensured microphone is ON")
            except Exception:
                pass
            time.sleep(5)

if __name__ == "__main__":
    if MEET_URL:
        join_meet_auto(MEET_URL)
    else:
        print("❌ No meet URL provided")


