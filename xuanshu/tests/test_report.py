"""Agent-ready deterministic dossier: trace, optional flows and parity on all transports."""
import json
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.engines import BirthInput
from app.main import app
from app.mcp import inventory, process_rpc
from app.report import ReportRequest, structured_report
from frontend_source import workbench_js

BASE = {'birth_datetime': '2000-08-16T04:00', 'timezone': 'Asia/Shanghai'}
CLIENT = TestClient(app)


def test_report_is_deterministic_and_traceable():
    req=ReportRequest(birth=BirthInput(**BASE))
    a,b=structured_report(req),structured_report(req)
    assert a==b
    assert a['overview']['pillars']==['庚辰','甲申','丙午','庚寅']
    assert a['overview']['star_counts']=={'main':14,'auxiliary':44,'original_selected':18,'additional_named':26}
    assert [x['id'] for x in a['sections']]==['method','bazi','ziwei','quality']
    assert [x['tool'] for x in a['tool_trace']]==['bazi_chart','ziwei_chart','chart_quality_audit']
    assert len(a['markdown'])>100 and '## 四柱与藏干统计' in a['markdown']
    assert a['annual'] is None and a['time_audit'] is None
    assert '科学' in a['markdown']


def test_report_with_year_and_time_audit():
    req=ReportRequest(birth=BirthInput(**BASE,longitude=104.0667),lunar_year=2026,include_time_audit=True)
    data=structured_report(req)
    assert len(data['sections'])==6
    assert len(data['tool_trace'])==5
    assert len(data['annual']['transformations'])==4
    assert len(data['time_audit']['choices'])==3
    assert data['sections'][-1]['id']=='time_audit'
    assert '2026 农历年干四化叠加' in data['markdown']


def test_report_non_optional_time_audit_requires_longitude():
    with pytest.raises(ValidationError,match='longitude'):
        ReportRequest(birth=BirthInput(**BASE),include_time_audit=True)


@pytest.mark.parametrize('bad_year',[0,1900,2100,3000])
def test_report_invalid_year(bad_year):
    with pytest.raises(ValidationError):
        ReportRequest(birth=BirthInput(**BASE),lunar_year=bad_year)


def test_report_rejects_extra_fields():
    with pytest.raises(ValidationError):
        ReportRequest(birth=BirthInput(**BASE),arbitrary='ignored')


def test_report_rest_and_auth(monkeypatch):
    request={'birth':BASE,'lunar_year':2026}
    r=CLIENT.post('/api/report',json=request)
    assert r.status_code==200,r.text
    assert r.json()['system']=='deterministic-multitool-dossier'
    assert r.headers['cache-control']=='no-store'
    bad=CLIENT.post('/api/report',json={'birth':BASE,'include_time_audit':True})
    assert bad.status_code==422
    monkeypatch.setenv('MCP_BEARER_TOKEN','secret')
    assert CLIENT.post('/api/report',json=request).status_code==401
    assert CLIENT.post('/api/report',json=request,headers={'Authorization':'Bearer secret'}).status_code==200


def test_report_mcp_and_prompt():
    counts=inventory()
    for method, key, kind in (('tools/list','tools','mcp_tools'),('resources/list','resources','mcp_resources'),('prompts/list','prompts','mcp_prompts')):
        assert len(process_rpc({'jsonrpc':'2.0','id':1,'method':method})['result'][key])==counts[kind]
    resp=process_rpc({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{
        'name':'structured_report','arguments':{'birth':BASE,'lunar_year':2026}}})
    assert resp['result']['isError'] is False
    assert resp['result']['structuredContent']['system']=='deterministic-multitool-dossier'
    prompt=process_rpc({'jsonrpc':'2.0','id':2,'method':'prompts/get','params':{'name':'prepare-report'}})
    assert 'structured_report' in prompt['result']['messages'][0]['content']['text']


def test_report_cli_json_output():
    command=[sys.executable,'-m','app.cli','report','--date','2000-08-16T04:00',
             '--longitude','104.0667','--year','2026','--audit-time']
    proc=subprocess.run(command,text=True,capture_output=True,timeout=20)
    assert proc.returncode==0,proc.stderr
    result=json.loads(proc.stdout)
    assert len(result['sections'])==6
    assert len(result['tool_trace'])==5


def test_report_frontend_skill_wiring():
    from pathlib import Path
    root=Path(__file__).resolve().parents[1]
    assert (root/'static/index.html').read_text(encoding='utf-8').count('data-tab=') == 29
    assert "'/api/report'" in workbench_js()
    skill=(root/'skills/structured-dossier/SKILL.md').read_text(encoding='utf-8')
    assert 'structured_report' in skill and 'provenance' in skill
    assert CLIENT.get('/api/capabilities').json()['counts']==inventory()


def test_report_explains_the_terms_it_uses():
    """The glossary comes from docs/rules/glossary.md, lists only terms the report uses, and never grades anything."""
    from pathlib import Path

    from app.glossary import glossary, terms_in
    entries = glossary()
    assert len(entries) >= 40 and len({e['term'] for e in entries}) == len(entries)
    root = Path(__file__).resolve().parents[1]
    for e in entries:
        assert e['system'] in {'历法', '八字', '紫微', '奇门'} and e['definition'] and e['in_xuanshu']
        assert e['names'] == e['term'].split('、') and e['term_en'] and e['term_ja'] and not any('、' in a for a in e['aliases'])
        assert (root / e['rule_doc']).is_file(), e['rule_doc']
        assert not any(word in e['definition'] + e['in_xuanshu'] for word in ('大吉', '大凶', '吉利', '凶险', '好运', '坏运'))
    out = structured_report(ReportRequest(birth=BirthInput(birth_datetime='2000-08-16T04:00', gender='male'),
                                          include_dayun=True, lunar_year=2026))
    before = out['markdown'].split('## 术语解释')[0]
    assert out['glossary'] and all(any(n in before for n in (*g['names'], *g['aliases'])) for g in out['glossary'])
    assert [g['term'] for g in out['glossary']] == [g['term'] for g in terms_in(before)]
    # The report names what it shows in words the glossary explains: 木三局 as a 五行局, （庙） as a brightness.
    assert {'四柱', '日主', '命宫', '大运', '生年四化', '五行局', '亮度', '辅星与杂曜', '23:00 换日'} <= {g['term'] for g in out['glossary']}
    # Terms explained together are one headword, not aliases of each other.
    lunar = next(e for e in entries if '闰月' in e['names'])
    assert lunar['term'] == '农历、闰月' and lunar['aliases'] == [] and '流年' in {e['term'] for e in entries}
    audited = structured_report(ReportRequest(birth=BirthInput(birth_datetime='2000-08-16T04:00', gender='male', longitude=104.07),
                                              include_time_audit=True))
    assert {'平太阳时', '真太阳时', '均时差'} <= {g['term'] for g in audited['glossary']}
    assert 'mean_solar' not in audited['markdown'] and 'apparent_solar' not in audited['markdown']
    section = out['markdown'].split('## 术语解释')[1].split('## 适用边界')[0]
    assert section.count('\n- **') == len(out['glossary']) and 'docs/rules/glossary.md' in section
    text = process_rpc({'jsonrpc': '2.0', 'id': 1, 'method': 'resources/read', 'params': {'uri': 'astro://rules/glossary'}})
    assert '| 命宫 | 紫微 |' in text['result']['contents'][0]['text']
