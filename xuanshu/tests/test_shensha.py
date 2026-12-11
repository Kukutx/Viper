"""BaZi auxiliary stars (神煞): tables, placement on the pillars, luck and year pillars, and agreement with the
Zi Wei tables that share a rule."""
from __future__ import annotations

import re
from pathlib import Path

from fastapi.testclient import TestClient

from app.advanced import DayunRequest, dayun_sequence
from app.engines import BRANCHES, KUI_YUE_BY_STEM, LUCUN_BY_STEM, STEMS, TIANMA_BY_BRANCH, BirthInput, _star_positions, calculate_bazi
from app.main import app
from app.mcp import process_rpc
from app.shensha import RULE_BY_NAME, RULES, SEXAGENARY, natal_bases, natal_shensha, nayin_phase, stars_on
from app.ziwei_extensions import year_branch_cycles
from frontend_source import workbench_js

ROOT = Path(__file__).resolve().parents[1]
BIRTH = {'birth_datetime': '1990-05-17T08:30', 'timezone': 'Asia/Shanghai'}


def names(stars):
    return [star['name'] for star in stars]


def test_every_rule_has_a_full_table_a_rule_and_a_source():
    assert len(RULES) == len(RULE_BY_NAME) == 26
    for rule in RULES:
        assert rule['rule'] and rule['source'], rule['name']
        keys = set(rule['table'])
        if rule['name'] == '羊刃':
            assert keys == set(STEMS[::2])  # the five yang stems only
        elif rule['name'] == '金神':
            assert keys == {'甲'}  # 此格六甲日为主
        elif rule['bases'] == ('day_pillar',):
            assert keys <= set(SEXAGENARY) and all(rule['table'][k] == k for k in keys), rule['name']
        elif rule['bases'] == ('year_nayin',):
            assert keys == set('金木水火土'), rule['name']
        elif rule['bases'][0].endswith('stem'):
            assert keys == set(STEMS), rule['name']
        else:
            assert keys == set(BRANCHES), rule['name']


def test_a_known_chart():
    # 庚午 辛巳 壬午 甲辰: day stem 壬 (天乙 卯巳, 太极 申巳, 红艳 巳), month 巳 (天德 辛, 月德 庚), year and day 午 (寅午戌
    # group), year 午 (巳午未); the year's 纳音 路旁土 puts 学堂 and 词馆 on 戊申 and 丁亥, which the chart does not have.
    b = calculate_bazi(BirthInput(**BIRTH))
    assert [b['pillars'][k]['text'] for k in ('year', 'month', 'day', 'hour')] == ['庚午', '辛巳', '壬午', '甲辰']
    assert {k: names(p['shensha']) for k, p in b['pillars'].items()} == {
        'year': ['将星', '月德贵人'], 'month': ['天乙贵人', '亡神', '天德贵人', '太极贵人', '红艳'], 'day': ['将星'], 'hour': ['寡宿']}
    assert b['pillars']['month']['shensha'][0]['by'] == [{'basis': 'day_stem', 'value': '壬'}]
    assert b['pillars']['year']['shensha'][0]['by'] == [{'basis': 'year_branch', 'value': '午'}, {'basis': 'day_branch', 'value': '午'}]
    # The rules listed are those of the stars shown, in table order.
    assert names(b['shensha_rules']) == ['天乙贵人', '将星', '亡神', '寡宿', '天德贵人', '月德贵人', '太极贵人', '红艳']
    assert b['shensha_rules'][0]['source'] == '《三命通会》卷三·论天乙贵人'
    assert '不断吉凶' in b['rules']['shensha']


def test_the_hour_pillar_is_never_a_basis():
    morning = calculate_bazi(BirthInput(birth_datetime='1990-05-17T08:30', timezone='Asia/Shanghai'))
    evening = calculate_bazi(BirthInput(birth_datetime='1990-05-17T20:30', timezone='Asia/Shanghai'))
    assert morning['pillars']['hour']['text'] != evening['pillars']['hour']['text']
    for key in ('year', 'month', 'day'):
        assert morning['pillars'][key]['shensha'] == evening['pillars'][key]['shensha']


def test_yang_ren_only_for_yang_day_stems_and_kui_gang_only_on_the_day_pillar():
    pillars = {'year': '甲子', 'month': '丙寅', 'day': '乙卯', 'hour': '庚辰'}
    assert '羊刃' not in [n for stars in natal_shensha(pillars).values() for n in names(stars)]
    pillars = {'year': '庚辰', 'month': '戊寅', 'day': '庚辰', 'hour': '丙子'}
    found = natal_shensha(pillars)
    assert '魁罡' in names(found['day']) and '魁罡' not in names(found['year'])
    assert '魁罡' not in names(stars_on('庚辰', natal_bases(pillars)))  # luck and year pillars do not carry it


def test_tables_shared_with_zi_wei_agree():
    for i, branch in enumerate(BRANCHES):
        cycle = {name: BRANCHES[pos] for pos, name in year_branch_cycles(i)['jiangqian'].items()}
        for name in ('将星', '华盖', '劫煞', '咸池', '亡神'):
            assert RULE_BY_NAME[name]['table'][branch] == cycle[name], (name, branch)
        assert RULE_BY_NAME['驿马']['table'][branch] == BRANCHES[TIANMA_BY_BRANCH[i]]
        # The Zi Wei engine's own placement (day, bureau, month, hour and stem do not move these two).
        ziwei = _star_positions(1, 2, 1, 0, 0, i)
        assert RULE_BY_NAME['红鸾']['table'][branch] == BRANCHES[ziwei['红鸾']]
        assert RULE_BY_NAME['天喜']['table'][branch] == BRANCHES[ziwei['天喜']]
    for i, stem in enumerate(STEMS):
        assert RULE_BY_NAME['禄神']['table'][stem] == BRANCHES[LUCUN_BY_STEM[i]]  # 禄存
        if i % 2 == 0:
            assert RULE_BY_NAME['羊刃']['table'][stem] == BRANCHES[(LUCUN_BY_STEM[i] + 1) % 12]  # 擎羊
        # 天乙贵人 sits where Zi Wei puts 天魁 and 天钺.
        assert set(RULE_BY_NAME['天乙贵人']['table'][stem]) == {BRANCHES[pos] for pos in KUI_YUE_BY_STEM[i]}


def test_luck_and_year_pillars_carry_stars_by_the_natal_bases():
    data = dayun_sequence(DayunRequest(birth=BirthInput(**BIRTH, gender='male'), periods=9, include_years=True))
    natal = calculate_bazi(BirthInput(**BIRTH, gender='male'))
    bases = natal_bases({k: p['text'] for k, p in natal['pillars'].items()})
    shown = set()
    for period in data['periods']:
        for item in [period['natal_interactions'], *period['years']]:
            assert item['shensha'] == stars_on(item['pillar'], bases)
            shown |= set(names(item['shensha']))
    assert '魁罡' not in shown and shown
    assert names(data['shensha_rules']) == [rule['name'] for rule in RULES if rule['name'] in shown]
    assert any('神煞' in line for line in data['limitations'])


def test_rest_and_mcp_return_the_same_stars():
    rest = TestClient(app).post('/api/bazi', json=BIRTH).json()
    reply = process_rpc({'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': 'bazi_chart', 'arguments': BIRTH}})
    mcp = reply['result']['structuredContent']
    assert mcp['shensha_rules'] == rest['shensha_rules'] and {k: p['shensha'] for k, p in mcp['pillars'].items()} == {
        k: p['shensha'] for k, p in rest['pillars'].items()}
    tools = process_rpc({'jsonrpc': '2.0', 'id': 2, 'method': 'tools/list'})['result']['tools']
    assert 'shensha' in next(t for t in tools if t['name'] == 'bazi_chart')['description']


def test_stars_from_the_san_ming_tong_hui_follow_its_own_text():
    for i, stem in enumerate(STEMS):
        assert RULE_BY_NAME['金舆']['table'][stem] == BRANCHES[(LUCUN_BY_STEM[i] + 2) % 12]  # 禄前二辰
    # 红艳 as the book lists it (甲乙逢午……壬巳), not the 乙申、戊辰、壬子 of the 星学大成 and the common table.
    assert ''.join(RULE_BY_NAME['红艳']['table'][s] for s in STEMS) == '午午寅未子辰戌酉巳申'
    # 太极: each stem has a beginning and an end; 戊己 喜生乎申，得辰戌丑未为正库, so 申 as well as the four stores.
    assert [RULE_BY_NAME['太极贵人']['table'][s] for s in STEMS] == ['子午', '子午', '卯酉', '卯酉', '申辰戌丑未', '申辰戌丑未', '寅亥', '寅亥',
                                                                 '申巳', '申巳']


def test_the_page_names_every_basis_a_rule_reads():
    app_js = workbench_js()
    line = next(line for line in app_js.splitlines() if line.startswith('const SHENSHA_BASIS = {'))
    assert {basis for rule in RULES for basis in rule['bases']} == set(re.findall(r'(\w+): \'', line))


def test_xue_tang_and_ci_guan_are_the_true_seats_of_the_years_na_yin():
    # 金命见辛巳 (学堂) and 壬申 (词馆) are the book's own examples; the others follow 余以类推.
    assert RULE_BY_NAME['学堂']['table'] == {'金': '辛巳', '木': '己亥', '水': '甲申', '火': '丙寅', '土': '戊申'}
    assert RULE_BY_NAME['词馆']['table'] == {'金': '壬申', '木': '庚寅', '水': '癸亥', '火': '乙巳', '土': '丁亥'}
    born, office = {'金': '巳', '木': '亥', '水': '申', '火': '寅', '土': '申'}, {'金': '申', '木': '寅', '水': '亥', '火': '巳', '土': '亥'}
    for phase in '金木水火土':
        for name, place in (('学堂', born), ('词馆', office)):
            pillar = RULE_BY_NAME[name]['table'][phase]
            assert pillar[1] == place[phase] and nayin_phase(pillar) == phase
    # 辛巳 is 白蜡金: on the day pillar it is the year's 学堂, but the year pillar is not its own.
    pillars = {'year': '辛巳', 'month': '壬申', 'day': '辛巳', 'hour': '丙寅'}
    found = natal_shensha(pillars)
    assert '学堂' in names(found['day']) and '词馆' in names(found['month']) and not {'学堂', '词馆'} & set(names(found['year']))
    assert found['day'][[n['name'] for n in found['day']].index('学堂')]['by'] == [{'basis': 'year_nayin', 'value': '金'}]
    bases = natal_bases(pillars)
    assert '学堂' in names(stars_on('辛巳', bases)) and '词馆' in names(stars_on('壬申', bases))  # a luck or year pillar can carry them
    assert not {'学堂', '词馆'} & set(names(stars_on('丁巳', bases)))  # 丁巳 is on 巳 but its 纳音 is 沙中土


def test_shi_e_da_bai_is_the_lu_in_the_void_rule_and_corrects_the_printed_yi_chou():
    # 「六甲旬中十个日值、禄入空亡」: the day stem has its 禄 on one of the two branches its own decade leaves out.
    def lu_in_void(pillar):
        i = SEXAGENARY.index(pillar)
        start = i - i % 10
        return RULE_BY_NAME['禄神']['table'][pillar[0]] in BRANCHES[(start + 10) % 12] + BRANCHES[(start + 11) % 12]
    computed = {p for p in SEXAGENARY if lu_in_void(p)}
    assert set(RULE_BY_NAME['十恶大败']['table']) == computed and len(computed) == 10
    # The 渊海子平 verse prints 乙丑; the rule gives 己丑 instead and nothing else differs.
    printed = set('甲辰 乙巳 壬申 丙申 丁亥 庚辰 戊戌 癸亥 辛巳 乙丑'.split())
    assert printed - computed == {'乙丑'} and computed - printed == {'己丑'}
    assert '己丑' in RULE_BY_NAME['十恶大败']['rule'] and '乙丑' in RULE_BY_NAME['十恶大败']['rule']


def test_yin_cha_yang_cuo_and_gu_luan_follow_the_san_ming_tong_hui_lists():
    assert set(RULE_BY_NAME['阴差阳错']['table']) == set('丙子 丁丑 戊寅 辛卯 壬辰 癸巳 丙午 丁未 戊申 辛酉 壬戌 癸亥'.split())
    # 木火逢蛇, 金猪, 土猴, 木虎: every pillar of the sixty with a stem of that phase on that branch, then 丙午、戊午、壬子.
    phase = dict(zip(STEMS, '木木火火土土金金水水', strict=True))
    verse = [('木', '巳'), ('火', '巳'), ('金', '亥'), ('土', '申'), ('木', '寅')]
    from_verse = {p for p in SEXAGENARY for element, branch in verse if phase[p[0]] == element and p[1] == branch}
    assert from_verse == {'乙巳', '丁巳', '辛亥', '戊申', '甲寅'}
    assert set(RULE_BY_NAME['孤鸾']['table']) == from_verse | {'丙午', '戊午', '壬子'}


def test_day_pillar_stars_only_on_the_natal_day_and_jin_shen_only_on_the_natal_hour():
    pillars = {'year': '甲辰', 'month': '丙子', 'day': '甲辰', 'hour': '乙丑'}
    found = natal_shensha(pillars)
    assert '十恶大败' in names(found['day']) and '十恶大败' not in names(found['year'])
    assert found['day'][names(found['day']).index('十恶大败')]['by'] == [{'basis': 'day_pillar', 'value': '甲辰'}]
    assert '金神' in names(found['hour']) and found['hour'][names(found['hour']).index('金神')]['by'] == [{'basis': 'day_stem', 'value': '甲'}]
    bases = natal_bases(pillars)
    for pillar in ('甲辰', '丙子', '丙午', '乙丑', '己巳', '癸酉'):  # luck and year pillars carry none of them
        assert not {'十恶大败', '阴差阳错', '孤鸾', '金神', '魁罡'} & set(names(stars_on(pillar, bases)))
    # 金神 is the three hour pillars on a 甲 day only: on a 己 day (the other day with these hours) it is not marked.
    assert '金神' not in names(natal_shensha({**pillars, 'day': '己巳', 'hour': '癸酉'})['hour'])
    for hour in ('乙丑', '己巳', '癸酉'):
        assert '金神' in names(natal_shensha({**pillars, 'day': '甲子', 'hour': hour})['hour'])
    assert '金神' not in names(natal_shensha({**pillars, 'day': '甲子', 'hour': '丙寅'})['hour'])
    # 丙午 is both 阴差阳错 and 孤鸾; 戊申 is both as well.
    assert {'阴差阳错', '孤鸾'} <= set(names(natal_shensha({**pillars, 'day': '丙午'})['day']))


def test_tian_chu_reads_the_verse_through_the_usual_zodiac_branches():
    # 甲丙爱行双女游，乙丁狮子己金牛，戊坐阴阳庚鱼腹……癸用天蝎壬人马，辛到宝瓶禄自由
    verse = {'甲': '双女', '丙': '双女', '乙': '狮子', '丁': '狮子', '己': '金牛', '戊': '阴阳', '庚': '鱼腹', '癸': '天蝎',
             '壬': '人马', '辛': '宝瓶'}
    sign_branch = {'宝瓶': '子', '人马': '寅', '天蝎': '卯', '双女': '巳', '狮子': '午', '阴阳': '申', '金牛': '酉', '鱼腹': '亥'}
    assert RULE_BY_NAME['天厨贵人']['table'] == {stem: sign_branch[sign] for stem, sign in verse.items()}
    assert RULE_BY_NAME['天厨贵人']['bases'] == ('day_stem', 'year_stem')
    # Read from both stems like 天乙贵人, on the natal pillars and on luck and year pillars.
    pillars = {'year': '庚子', 'month': '丁亥', 'day': '甲子', 'hour': '己巳'}
    found = natal_shensha(pillars)
    assert found['hour'][names(found['hour']).index('天厨贵人')]['by'] == [{'basis': 'day_stem', 'value': '甲'}]
    assert found['month'][names(found['month']).index('天厨贵人')]['by'] == [{'basis': 'year_stem', 'value': '庚'}]
    assert '天厨贵人' in names(stars_on('辛巳', natal_bases(pillars)))


def test_new_sources_say_they_come_from_a_transcription_without_a_named_edition():
    for name in ('天厨贵人', '十恶大败', '阴差阳错', '孤鸾', '金神'):
        assert '据网上公开录文' in RULE_BY_NAME[name]['source'] and '未注明底本' in RULE_BY_NAME[name]['source'], name
    assert '不评估' in RULE_BY_NAME['金神']['rule'] and '己日' in RULE_BY_NAME['金神']['rule']


def test_quotes_keep_to_what_the_transcription_says():
    # 孤鸾: only the words that name the days, not the verse's verdicts; 金神: the bracketed note on 己 days as it stands;
    # 天厨: the chapter the transcription gives, with no section title of its own.
    gu_luan, jin_shen = RULE_BY_NAME['孤鸾']['rule'], RULE_BY_NAME['金神']['rule']
    assert '「木火逢蛇……金猪……土猴木虎……」' in gu_luan and not any(w in gu_luan for w in ('大不祥', '夫何在', '舞一场'))
    assert '「此格六甲日为主」，其后括注「己日亦可论，见卷九」' in jin_shen and '己日也可论' not in jin_shen
    assert RULE_BY_NAME['天厨贵人']['source'].startswith('《渊海子平》卷一（录文编号 4-8）歌诀「') and '天厨歌诀' not in RULE_BY_NAME['天厨贵人']['source']
    # The quotations are in simplified characters, converted from the traditional texts, and the chart says so.
    chart = calculate_bazi(BirthInput(birth_datetime='2000-08-16T04:00', timezone='Asia/Shanghai'))
    assert '繁体转成简体' in chart['rules']['shensha']
