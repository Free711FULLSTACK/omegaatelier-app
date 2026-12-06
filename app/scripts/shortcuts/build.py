"""Build and sign the public Omega navigation shortcuts using Apple's macOS CLI."""
from pathlib import Path
import plistlib
import subprocess
import tempfile
import uuid
import argparse

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / 'public' / 'shortcuts'
ENTRIES = [
    ('atelier', 'Omega Atelier', '/app'),
    ('projekte', 'Omega Projekte', '/app/entwuerfe'),
    ('profil', 'Omega Wohnung', '/app/profil'),
    ('geraete', 'Omega Geraete', '/app/mein-zwilling'),
]

def action(name, **parameters):
    return {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + name,
            'WFWorkflowActionParameters': parameters}

def open_url(path):
    return [action('url', WFURLActionURL='https://omegaatelier.de' + path), action('openurl')]

def workflow(name, actions):
    return {'WFWorkflowName': name, 'WFWorkflowActions': actions,
            'WFWorkflowClientVersion': '2600', 'WFWorkflowMinimumClientVersion': 900,
            'WFWorkflowIcon': {'WFWorkflowIconStartColor': 4282601983, 'WFWorkflowIconGlyphNumber': 61440},
            'WFWorkflowTypes': [], 'WFWorkflowInputContentItemClasses': [],
            'WFWorkflowImportQuestions': []}

def attachment(uid, name):
    return {'Value': {'Type': 'ActionOutput', 'OutputUUID': uid, 'OutputName': name},
            'WFSerializationType': 'WFTextTokenAttachment'}

def text(value, uid=None, name='Text'):
    data = {'string': value}
    if uid:
        data['attachmentsByRange'] = {'{%d, 1}' % value.index('\ufffc'):
            {'Type': 'ActionOutput', 'OutputUUID': uid, 'OutputName': name}}
    return {'Value': data, 'WFSerializationType': 'WFTextTokenString'}

def dictionary(values):
    return {'Value': {'WFDictionaryFieldValueItems': [
        {'WFItemType': 0, 'WFKey': text(k), 'WFValue': v if isinstance(v, dict) else text(v)}
        for k, v in values.items()]}, 'WFSerializationType': 'WFDictionaryFieldValue'}

def robot_status():
    key, nonce, nonce_value, payload, response, speech = [str(uuid.uuid4()) for _ in range(6)]
    auth = text('Bearer \ufffc', key)
    actions = [
        action('comment', WFCommentActionText='Omega Atelier – persönlicher Roboterstatus. Einmalig einen Zugang mit der Berechtigung „Status und Akku“ auf omegaatelier.de/app/kurzbefehle erstellen und unten einsetzen. Dein Mac muss verbunden sein. Diesen Kurzbefehl nach Einsetzen des Schlüssels privat halten.'),
        action('gettext', WFTextActionText='DEIN_PERSOENLICHER_ZUGANG', UUID=key),
        action('downloadurl', WFURL='https://omegaatelier.de/api/shortcuts/v1/request-id', WFHTTPMethod='GET', WFHTTPHeaders=dictionary({'Authorization': auth}), ShowHeaders=True, UUID=nonce),
        action('getvalueforkey', WFDictionaryKey='id', WFInput=attachment(nonce,'Contents of URL'), UUID=nonce_value),
        action('gettext', WFTextActionText='{"action":"robot.status","parameters":{}}', UUID=payload),
        action('downloadurl', WFURL='https://omegaatelier.de/api/shortcuts/v1/run', WFHTTPMethod='POST',
               WFHTTPHeaders=dictionary({'Authorization':auth,'Content-Type':'application/json','Idempotency-Key':text('\ufffc',nonce_value,'Dictionary Value')}),
               WFHTTPBodyType='File', WFRequestVariable=attachment(payload,'Text'), ShowHeaders=True, UUID=response),
        action('getvalueforkey', WFDictionaryKey='speech', WFInput=attachment(response,'Contents of URL'), UUID=speech),
        action('speaktext', WFText=text('\ufffc',speech,'Dictionary Value')),
    ]
    data=workflow('Omega Roboterstatus',actions)
    data['WFWorkflowImportQuestions']=[{'Category':'Parameter','ParameterKey':'WFTextActionText','ActionIndex':1,
        'Text':'Deinen persönlichen Omega-Zugang mit der Berechtigung Status und Akku einsetzen.', 'DefaultValue':''}]
    return data

parser=argparse.ArgumentParser()
parser.add_argument('--force', action='store_true', help='Re-sign files after changing a workflow')
parser.add_argument('--only', help='Build only the named shortcut slug')
options=parser.parse_args()
DEST.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as temp:
    outputs = [(slug, workflow(name, open_url(path))) for slug, name, path in ENTRIES]
    group = str(uuid.uuid4())
    menu = [action('choosefrommenu', WFControlFlowMode=0, GroupingIdentifier=group,
                   WFMenuPrompt='Omega Atelier', WFMenuItems=[name for _, name, _ in ENTRIES])]
    for _, name, path in ENTRIES:
        menu += [action('choosefrommenu', WFControlFlowMode=1, GroupingIdentifier=group, WFMenuItemTitle=name)] + open_url(path)
    menu += [action('choosefrommenu', WFControlFlowMode=2, GroupingIdentifier=group)]
    outputs.append(('action-button', workflow('Omega Action Button', menu)))
    outputs.append(('roboterstatus', robot_status()))
    for slug, data in outputs:
        if options.only and slug != options.only:
            continue
        file = Path(temp) / (data['WFWorkflowName'] + '.shortcut')
        file.write_bytes(plistlib.dumps(data, fmt=plistlib.FMT_BINARY))
        if (DEST / file.name).exists() and not options.force:
            continue
        result = subprocess.run(['shortcuts', 'sign', '--mode', 'anyone', '--input', str(file),
                                 '--output', str(DEST / file.name)], capture_output=True, timeout=180)
        if result.returncode:
            raise SystemExit('Apple signing failed for ' + slug + ': ' + result.stderr.decode()[:500])
        print('Signed', slug, flush=True)
