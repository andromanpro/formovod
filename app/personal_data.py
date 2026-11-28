"""Pseudonyms for model traffic using the local IIkona Natasha service."""
import asyncio
from collections import OrderedDict
import json
from pathlib import Path
import re

import httpx


NER_URL = 'http://127.0.0.1:9002/detect'
TOKEN = re.compile(r'\[PD_[A-Z]+_\d{4,}\]')
CYRILLIC = re.compile(r'[А-ЯЁа-яё]{2}')
DETECTORS = {
    'EMAIL': re.compile(r'(?<![\w.+-])[\w.+-]+@[\w.-]+\.[a-zа-яё]{2,}(?![\w.-])', re.I),
    'PHONE': re.compile(r'(?<!\w)(?:\+7|8)[ \t.-]*(?:\(\d{3}\)|\d{3})(?:[ \t.-]*\d){7}(?!\d)'),
    'SNILS': re.compile(r'(?<!\d)\d{3}-\d{3}-\d{3}[ \t-]+\d{2}(?!\d)'),
    'INN': re.compile(r'\bИНН\s*[:№]?\s*(\d{12}|\d{10})(?!\d)', re.I),
    'PASSPORT': re.compile(r'\bпаспорт\s*(?:серия\s*)?[:№]?\s*(\d{2}[ \t]?\d{2}[ \t]+(?:№[ \t]*)?\d{6})(?!\d)', re.I),
}
NER_KINDS = {'ФИО': 'PERSON', 'ОРГАНИЗАЦИЯ': 'ORG', 'АДРЕС': 'ADDRESS', 'ДАТАРОЖДЕНИЯ': 'BIRTH'}
LOCAL_ARGUMENTS = {
    'inspect_1c': ('query',), 'type_1c': ('text',), 'read_1c': ('expected',),
    'read_report_1c': ('query',),
    'list_workbooks': ('query',), 'read_workbook': ('file', 'sheet'),
}


class PersonalDataUnavailable(RuntimeError):
    """Protected traffic is unavailable until the local detector answers."""


def load_preferences(path=None):
    if path is None:
        import os
        path = Path(os.getenv('APPDATA') or Path.home()) / 'Formovod' / 'settings.json'
    try:
        value = json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


async def detect(text):
    try:
        async with httpx.AsyncClient(trust_env=False, follow_redirects=False, timeout=6) as client:
            response = await client.post(NER_URL, json={'text': text})
            response.raise_for_status()
            body = response.json()
        if not isinstance(body, dict) or body.get('ok') is not True or not isinstance(body.get('entities'), list):
            raise ValueError('Invalid detector response')
        spans = []
        for entity in body['entities']:
            begin, end = entity.get('start'), entity.get('stop')
            if (type(begin) is not int or type(end) is not int or not 0 <= begin < end <= len(text)
                    or text[begin:end] != entity.get('text') or entity.get('type') not in NER_KINDS):
                raise ValueError('Invalid detected entity')
            spans.append((begin, end, NER_KINDS[entity['type']]))
        return spans
    except (httpx.HTTPError, ValueError, AttributeError, TypeError):
        raise PersonalDataUnavailable('Маскирование ПД недоступно. Проверьте локальный сервис Natasha на порту 9002.') from None


class PersonalData:
    def __init__(self):
        self.originals = {}
        self.tokens = {}
        self.cache = OrderedDict()
        self.lock = asyncio.Lock()

    def token(self, kind, text):
        key = (kind, text)
        if key not in self.tokens:
            token = f'[PD_{kind}_{len(self.tokens)+1:04d}]'
            self.tokens[key] = token
            self.originals[token] = text
        return self.tokens[key]

    def tool_arguments(self, name, arguments):
        visible = dict(arguments)
        for key in LOCAL_ARGUMENTS.get(name, ()):
            if isinstance(visible.get(key), str):
                visible[key] = TOKEN.sub(lambda match: self.originals.get(match[0], match[0]), visible[key])
        return visible

    async def mask(self, data):
        values = {}

        def collect(value):
            if isinstance(value, str):
                if value:
                    values[value] = None
            elif isinstance(value, (list, tuple)):
                for item in value:
                    collect(item)
            elif isinstance(value, dict):
                for key, item in value.items():
                    collect(key)
                    collect(item)

        def replace(value):
            if isinstance(value, str):
                return values.get(value, value)
            if isinstance(value, (list, tuple)):
                return [replace(item) for item in value]
            if isinstance(value, dict):
                return {replace(key): replace(item) for key, item in value.items()}
            return value

        collect(data)
        async with self.lock:
            pending = [value for value in values if value not in self.cache]
            detected = await self.detect_strings(pending)
            for value in pending:
                self.cache[value] = self.replace_spans(value, detected.get(value, ()))
            for value in values:
                values[value] = self.cache[value]
                self.cache.move_to_end(value)
            while len(self.cache) > 8000:
                self.cache.popitem(last=False)
        return replace(data)

    @staticmethod
    async def detect_strings(values):
        # Separate fields by blank lines so the lexer sees whole names and addresses.
        # Distribute detections back to their original strings using Python offsets.
        batch = []
        result = {}
        size = 0

        async def finish():
            joined = '\n\n'.join(value for _, value in batch)
            spans = sorted(await detect(joined))
            index = 0
            for begin, end, kind in spans:
                while index < len(batch) and begin >= batch[index][0] + len(batch[index][1]):
                    index += 1
                if index == len(batch):
                    break
                offset, value = batch[index]
                # A language model can join adjacent fields. Mask both parts if it did.
                while index < len(batch) and offset < end:
                    if end > offset and begin < offset + len(value):
                        result.setdefault(value, []).append((max(0, begin-offset), min(len(value), end-offset), kind))
                    if end <= offset + len(value) or index + 1 == len(batch):
                        break
                    index += 1
                    offset, value = batch[index]

        for value in values:
            if not CYRILLIC.search(value):
                continue
            if batch and size + len(value) > 25000:
                await finish()
                batch.clear()
                size = 0
            batch.append((size, value))
            size += len(value) + 2
        if batch:
            await finish()
        return result

    def replace_spans(self, text, ner):
        spans = list(ner)
        for kind, pattern in DETECTORS.items():
            spans.extend((*match.span(1 if pattern.groups else 0), kind) for match in pattern.finditer(text))
        combined = []
        for begin, end, kind in sorted(spans):
            if combined and combined[-1][1] > begin:
                first, last, current = combined[-1]
                combined[-1] = (first, max(end, last), current if last-first >= end-begin else kind)
            else:
                combined.append((begin, end, kind))
        masked = []
        offset = 0
        for begin, end, kind in combined:
            masked.extend((text[offset:begin], self.token(kind, text[begin:end])))
            offset = end
        masked.append(text[offset:])
        return ''.join(masked)


# Draw fresh pixels from protected data. Never use document pixels, HTML, CSS,
# input widgets or third-party images in this snapshot.
SCREEN = """({viewport, items}) => {
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f8f7ef';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const controls = items.filter(item => item.bounds && item.kind !== 'table');
  controls.sort((a,b) => Number(a.kind === 'field') - Number(b.kind === 'field'));
  ctx.font = '13px Segoe UI, sans-serif';
  ctx.textBaseline = 'middle';
  for (const {bounds: {x,y,width,height}, kind, value, label} of controls) {
    if (width < 3 || height < 3) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,width,height);
    ctx.clip();
    ctx.fillStyle = kind === 'cell' || kind === 'field' ? '#fff' : '#f2e6b0';
    ctx.fillRect(x,y,width,height);
    ctx.strokeStyle = '#b8b6a7';
    ctx.strokeRect(x+.5,y+.5,width-1,height-1);
    ctx.fillStyle = '#191914';
    const text = kind === 'field' && value && label ? `${label}: ${value}` : value || label || '';
    ctx.fillText(text,x+4,y+height/2);
    ctx.restore();
  }
  ctx.fillStyle = '#293b33';
  ctx.fillRect(Math.max(0,canvas.width-220),0,220,26);
  ctx.fillStyle = '#fff';
  ctx.fillText('Защищённая схема формы',Math.max(3,canvas.width-211),13);
  return canvas.toDataURL('image/png').split(',',2)[1];
}"""
