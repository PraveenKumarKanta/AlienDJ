import json,sys
from yt_dlp import YoutubeDL
with YoutubeDL(dict(quiet=True,extract_flat=True,playlistend=12,socket_timeout=10)) as y:
    rows=y.extract_info("ytsearch12:"+sys.argv[1],download=False)['entries']
    print(json.dumps([dict(title=t['title'],artist=t.get('channel') or t.get('uploader') or 'YouTube',
        duration=(t.get('duration') or 0)*1000,url='https://www.youtube.com/watch?v='+t['id'],
        cover='https://i.ytimg.com/vi/'+t['id']+'/mqdefault.jpg') for t in rows if t.get('id')]))
