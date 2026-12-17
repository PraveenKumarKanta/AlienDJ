"""Embed artwork and native music tags in the converted file."""
import json
import sys
from pathlib import Path
from mutagen.id3 import APIC, TALB, TCON, TDRC, TIT2, TPE1, TPE2, TRCK, WOAS, TSRC, TCOM
from mutagen.mp3 import MP3
from mutagen.mp4 import MP4, MP4Cover
from mutagen.wave import WAVE

fmt = sys.argv[1]
audio = dict(mp3=MP3, wav=WAVE, m4a=MP4)[fmt]('audio.' + fmt)
if audio.tags is None:
    audio.add_tags()
tags = audio.tags
meta = json.loads(Path('meta.json').read_text(encoding='utf-8'))
cover = Path('cover').read_bytes() if Path('cover').exists() else None
png = cover and cover.startswith(b'\x89PNG')
fields = [
    ('title', TIT2, '©nam'), ('artist', TPE1, '©ART'), ('album', TALB, '©alb'),
    ('albumArtist', TPE2, 'aART'), ('date', TDRC, '©day'), ('genre', TCON, '©gen'),
    ('composer', TCOM, '©wrt')
]
for key, frame, atom in fields:
    if meta.get(key):
        if fmt == 'm4a':
            tags[atom] = [str(meta[key])]
        else:
            tags.add(frame(encoding=3, text=str(meta[key])))
number = meta.get('number')
total = meta.get('total', 0)
if fmt == 'm4a':
    tags['©cmt'] = [meta['url']]
    if number:
        tags['trkn'] = [(number, total)]
    if meta.get('isrc'):
        tags['----:com.apple.iTunes:ISRC'] = [meta['isrc'].encode()]
    if cover:
        tags['covr'] = [MP4Cover(cover, imageformat=MP4Cover.FORMAT_PNG if png else MP4Cover.FORMAT_JPEG)]
    audio.save()
else:
    tags.add(WOAS(url=meta['url']))
    if meta.get('isrc'):
        tags.add(TSRC(encoding=3, text=meta['isrc']))
    if number:
        tags.add(TRCK(encoding=3, text=f'{number}/{total}' if total else str(number)))
    if cover:
        tags.add(APIC(encoding=3, mime='image/png' if png else 'image/jpeg', type=3, desc='Front cover', data=cover))
    audio.save(v2_version=3)
