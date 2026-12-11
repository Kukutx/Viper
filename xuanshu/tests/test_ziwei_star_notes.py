"""Zi Wei star notes from the 紫微斗数全书 (卷二 fields, 卷一 differences) and their place in palace_detail."""
from __future__ import annotations

import random
import re

from fastapi.testclient import TestClient

from app.engines import PALACE_NAMES, BirthInput, calculate_ziwei
from app.features import PalaceRequest, palace_detail
from app.main import app
from app.mcp import TOOLS, process_rpc
from app.ziwei_star_notes import BASIS, FIELDS, JUAN1, JUAN2, QUOTES, STAR_NOTES, notes_for

MAIN = ('紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军')
AUXILIARY = ('文昌', '文曲', '左辅', '右弼', '天魁', '天钺', '禄存', '擎羊', '陀罗', '火星', '铃星')
TRANSFORMATIONS = ('化禄', '化权', '化科', '化忌')
BIRTH = {'birth_datetime': '2000-08-16T14:30', 'timezone': 'Asia/Shanghai'}


def test_the_stars_with_text_have_a_note_and_no_other_star_does():
    assert set(STAR_NOTES) == set(FIELDS) == set(QUOTES) == {*MAIN, *AUXILIARY, *TRANSFORMATIONS}
    # The note keys are the engine's own star names (天钺, 铃星, 陀罗, not 天鉞, 鈴星, 陀羅).
    placed = set(calculate_ziwei(BirthInput(**BIRTH))['star_positions'])
    assert {*MAIN, *AUXILIARY} <= placed
    # 天马, 地空 and 地劫 have no phase in either chapter, so no note.
    assert not {'天马', '地空', '地劫'} & set(STAR_NOTES)


def test_every_note_quotes_its_line_and_names_an_unedited_transcription():
    for star, note in STAR_NOTES.items():
        assert set(note) == {'star', 'element', 'dipper', 'star_class', 'transform', 'governs', 'chapter', 'quote', 'qa',
                             'remark', 'source'}, star
        assert note['star'] == star and note['element'] and note['quote'] and note['chapter'] in (JUAN1, JUAN2)
        assert '未注明底本' in note['source'] and '紫微斗数全书' in note['source']
        # The phase given is the one the quoted line writes (天同 水金, 左辅 土 from the verse in 卷一).
        assert all(ch in note['quote'] for ch in note['element']), star
        if note['transform']:
            assert '化' in note['quote'], star
        if note['qa']:
            assert note['qa']['chapter'] == JUAN1 and note['qa']['quote'], star
    # No yin-yang anywhere: neither chapter gives one.
    assert not any('阴阳' in str(v) or 'yin' in k for note in STAR_NOTES.values() for k, v in note.items())
    assert '阴阳' in BASIS and '不断吉凶' in BASIS


def test_fields_as_the_text_writes_them():
    ziwei = STAR_NOTES['紫微']
    assert ziwei['transform'] == '化帝座' and '尊' not in ziwei['transform'] and '化帝座' in ziwei['quote']
    assert (ziwei['element'], ziwei['dipper'], ziwei['star_class'], ziwei['governs']) == ('土', '南北斗', '中天星', '为官禄主')
    assert STAR_NOTES['七杀']['transform'] is None and STAR_NOTES['七杀']['star_class'] == '降星'
    assert STAR_NOTES['天同']['element'] == '水金' and STAR_NOTES['天同']['qa']['difference'] == '卷一五行作水'
    assert STAR_NOTES['贪狼']['transform'] == '化桃花杀' and STAR_NOTES['巨门']['governs'] == '主是非'
    assert STAR_NOTES['陀罗']['transform'] == '化忌' and STAR_NOTES['擎羊']['qa']['difference'] == '卷一五行作火金'
    # 左辅 and 右弼: the transcribed 卷二 line is garbled, so their phase comes from the verse in 卷一 and says so.
    for star in ('左辅', '右弼'):
        assert STAR_NOTES[star]['chapter'] == JUAN1 and STAR_NOTES[star]['remark'] and STAR_NOTES[star]['qa'] is None
    assert [STAR_NOTES[t]['element'] for t in TRANSFORMATIONS] == ['土', '木', '水', '水']
    assert notes_for(['八座', '天魁', '天魁', '化科']) == [STAR_NOTES['天魁'], STAR_NOTES['化科']]


def test_every_star_whose_juan1_line_says_otherwise_names_the_difference():
    # 卷一 words the phase, the transformed nature or what the star governs differently for these stars.
    differing = {star for star, note in STAR_NOTES.items() if note['qa'] and note['qa']['difference']}
    assert differing == {'紫微', '太阳', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '擎羊', '陀罗'}
    assert STAR_NOTES['紫微']['qa']['difference'] == '卷一作「主掌造化樞機」'
    assert STAR_NOTES['天府']['qa']['difference'] == '卷一作「為財帛之主宰」'
    assert STAR_NOTES['廉贞']['qa']['difference'] == '卷一化气作「化囚為殺」'
    # Words given in 「」 are 卷一's own, in the transcription's characters, so they stand in the quoted 卷一 line.
    for star in differing:
        for words in re.findall('「(.*?)」', STAR_NOTES[star]['qa']['difference']):
            assert words in STAR_NOTES[star]['qa']['quote'], star


def test_callers_get_copies_and_cannot_change_the_notes():
    first = notes_for(['天同'])[0]
    first['element'] = '火'
    first['qa']['difference'] = None
    assert STAR_NOTES['天同']['element'] == '水金' and STAR_NOTES['天同']['qa']['difference'] == '卷一五行作水'
    assert notes_for(['天同']) == [STAR_NOTES['天同']] and notes_for(['天同'])[0] is not STAR_NOTES['天同']
    request = PalaceRequest(birth=BirthInput(**BIRTH), palace='命宫')
    one, two = palace_detail(request)['star_notes'], palace_detail(request)['star_notes']
    assert one and one == two
    for a, b in zip(one, two, strict=True):
        assert a is not b and (a['qa'] is None or a['qa'] is not b['qa'])


def test_every_placed_star_with_a_note_gets_it_in_palace_detail():
    rng = random.Random(20261211)
    seen = set()
    for _ in range(40):
        moment = f'{rng.randint(1901, 2099)}-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}T{rng.randint(0, 23):02d}:{rng.choice((0, 30)):02d}'
        birth = BirthInput(birth_datetime=moment, timezone='Asia/Shanghai')
        chart = calculate_ziwei(birth)
        for palace in PALACE_NAMES:
            detail = palace_detail(PalaceRequest(birth=birth, palace=palace))
            here = detail['palace']
            wanted = [s for s in [*here['main_stars'], *here['auxiliary_stars'], *(t['type'] for t in here['birth_year_transformations'])]
                      if s in STAR_NOTES]
            assert [n['star'] for n in detail['star_notes']] == wanted, (moment, palace)
            assert all(n == STAR_NOTES[n['star']] for n in detail['star_notes'])
            assert detail['star_notes_basis'] == BASIS
            seen |= set(wanted)
        # Every birth-year transformation lands in some palace and so gets its note there.
        assert {t['type'] for t in chart['birth_year_transformations']} == set(TRANSFORMATIONS)
    assert seen == set(STAR_NOTES)


def test_rest_and_mcp_return_the_same_notes_and_the_tool_describes_them():
    body = {'birth': BIRTH, 'palace': '命宫'}
    rest = TestClient(app).post('/api/palace', json=body).json()
    reply = process_rpc({'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': 'palace_detail', 'arguments': body}})
    mcp = reply['result']['structuredContent']
    assert rest['star_notes'] == mcp['star_notes'] and rest['star_notes_basis'] == mcp['star_notes_basis']
    assert rest['star_notes'] and rest == mcp
    description = TOOLS['palace_detail']['description']
    assert 'star_notes' in description and 'no edition' in description and 'yin-yang' in description and "'" not in description
