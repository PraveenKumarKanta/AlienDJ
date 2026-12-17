"""Read public track summaries without requesting any audio streams."""
import json
import sys
from yt_dlp import YoutubeDL
from yt_dlp.extractor.soundcloud import SoundcloudSearchIE

def summary(t):
    return dict(id=t['id'], title=t['title'], url=t.get('permalink_url'),
                artist=t['user']['username'], duration=t.get('full_duration') or t.get('duration'),
                cover=t.get('artwork_url'), unavailable=t.get('policy') in ('BLOCK','SNIP')
                or t.get('streamable') is False)

mode, value = sys.argv[1:]
with YoutubeDL({'quiet': True, 'socket_timeout': 10, 'noprogress': True}) as ydl:
    sc = SoundcloudSearchIE(ydl)
    sc.initialize()
    def read(endpoint, **query):
        return sc._call_api(sc._API_V2_BASE + endpoint, 'tracks', query=query)
    if mode == 'search':
        tracks = read('search/tracks', q=value, limit=20)['collection']
    else:
        ids = value.split(',')
        tracks = []
        for i in range(0, len(ids), 50):
            tracks.extend(read('tracks', ids=','.join(ids[i:i+50])))
    print(json.dumps([summary(t) for t in tracks if t.get('permalink_url')]))
