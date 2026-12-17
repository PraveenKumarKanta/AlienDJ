"""Keep Windows awake during playback without keeping the display lit."""
import ctypes
import sys

continuous = 0x80000000
system_required = 0x00000001
request = ctypes.windll.kernel32.SetThreadExecutionState
request.argtypes = [ctypes.c_uint32]
request.restype = ctypes.c_uint32
if not request(continuous | system_required):
    raise OSError("Could not request system availability")
try:
    print("Active", flush=True)
    sys.stdin.buffer.read(1)
finally:
    request(continuous)
