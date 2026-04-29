from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit, join_room, leave_room
import os, json, base64

app = Flask(__name__)
app.config['SECRET_KEY'] = 'pitchcom-secret-2024'
socketio = SocketIO(app, cors_allowed_origins="*", max_http_buffer_size=10 * 1024 * 1024)

rooms = {}  # room_code -> [sid1, sid2]
sid_to_room = {}
sid_to_role = {}  # sid -> 'sender' or 'receiver'

UPLOAD_DIR = os.path.join(os.path.dirname(__file__), 'static', 'audio')
os.makedirs(UPLOAD_DIR, exist_ok=True)

@app.route('/')
def index():
    return render_template('index.html')

@socketio.on('join_room')
def on_join(data):
    room = data['room']
    role = data['role']  # 'sender' or 'receiver'
    sid = request.sid

    if room not in rooms:
        rooms[room] = []

    if sid not in rooms[room]:
        rooms[room].append(sid)

    sid_to_room[sid] = room
    sid_to_role[sid] = role
    join_room(room)

    emit('room_status', {
        'members': len(rooms[room]),
        'role': role,
        'room': room
    }, to=room)

    print(f"[JOIN] {sid} joined room {room} as {role} | total: {len(rooms[room])}")

@socketio.on('send_pitch')
def on_send_pitch(data):
    sid = request.sid
    room = sid_to_room.get(sid)
    if room:
        emit('receive_pitch', data, to=room, skip_sid=sid)
        print(f"[PITCH] room={room} pitch={data.get('label')}")

@socketio.on('send_audio')
def on_send_audio(data):
    sid = request.sid
    room = sid_to_room.get(sid)
    if room:
        emit('receive_audio', data, to=room, skip_sid=sid)
        print(f"[AUDIO] room={room} custom recording")

@socketio.on('disconnect')
def on_disconnect():
    sid = request.sid
    room = sid_to_room.pop(sid, None)
    sid_to_role.pop(sid, None)
    if room and room in rooms:
        rooms[room] = [s for s in rooms[room] if s != sid]
        emit('room_status', {
            'members': len(rooms[room]),
            'room': room
        }, to=room)
        if not rooms[room]:
            del rooms[room]
    print(f"[LEAVE] {sid} left room {room}")

if __name__ == '__main__':
    # 클라우드 배포 시 자동으로 할당되는 PORT를 사용하고, 로컬에서는 5000을 사용합니다.
    port = int(os.environ.get('PORT', 5000))
    
    print("=" * 50)
    print("  ⚾  PitchCom Server Running!")
    print(f"  Port: {port}")
    print("=" * 50)
    
    socketio.run(app, host='0.0.0.0', port=port, debug=False)