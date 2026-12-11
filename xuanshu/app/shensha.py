"""Traditional auxiliary stars (神煞) of a BaZi chart, each with the rule that places it and where it comes from.

Only stars whose placement could be read in a classical text are included; ``source`` names the chapter of
the 三命通会 (Ming dynasty, 万民英; read in the 文渊阁四库全书 text). 红鸾 and 天喜 use the Zi Wei Dou Shu table
the Zi Wei chart here already applies, read from the 立春 year branch like every BaZi basis (the Zi Wei chart
reads the lunar year). Where the book does not say which natal stem a star is read from (太极, 红艳), it is read
like 天乙贵人 from the day and the year stem; 金舆 is read the same way, though the one example in the book (甲子人)
reads the year stem. 太极 keeps the 申 the book gives 戊 and 己 next to 辰戌丑未. 学堂 and 词馆 follow the 正位 rule
the chapter opens with (by the 纳音 of the year pillar); the readings by stem the same chapter goes on to record
(甲见亥, 乙见午 by the day stem after the 子平, and the 官贵学堂) are not used. 红艳 follows the table in this book, which differs
from the 红艳煞歌 in the 星学大成 and from the table in common use today. Stars with competing tables (文昌, 福星,
...) or no classical rule found (国印, 天医) are left out. These are traditional
labels only: no good-or-bad reading and no score.

Five stars come from a public online transcription of the 三命通会 and the 渊海子平 that names no edition, and their
``source`` says so: 十恶大败 is computed from the rule the 三命通会 states (the ten days of the six 甲 decades whose
stem has its 禄 in the void of its own decade), which gives 己丑 where the 渊海子平 verse prints 乙丑; 阴差阳错 and 孤鸾 are the
day pillars the 三命通会 lists (孤鸾 from its verse, keeping only pairs that exist in the sixty); 金神 is only the label
of the three hour pillars on a 甲 day, without the month and fire conditions the books go on to discuss; 天厨贵人 reads
the 渊海子平 verse, whose places are zodiac signs, through the usual sign-to-branch correspondence, which the verse does
not state, from the day and the year stem like 天乙贵人, since the verse names no stem.

Quotations in ``rule`` and ``source`` are given in simplified characters, converted from the traditional characters of
the text they were read in (the 四库全书 text or the transcription); the Zi Wei star notes keep the transcription's own.
"""
from __future__ import annotations

from typing import Any

from .ganzhi import BRANCHES as BRANCH_ORDER, SEASONS, SEXAGENARY, STEMS, TRIADS
from .reference import NAYIN_NAMES

KUIGANG = ('庚辰', '壬辰', '戊戌', '庚戌')
# Where each phase is born (长生) and comes to office (临官); 土 follows 水, as in the 三命通会's own 学堂 lists.
PHASE_BIRTH = {'金': '巳', '木': '亥', '水': '申', '火': '寅', '土': '申'}
PHASE_OFFICE = {'金': '申', '木': '寅', '水': '亥', '火': '巳', '土': '亥'}


def nayin_phase(pillar: str) -> str:
    """The phase of the 纳音 of a pillar: 辛巳 is 白蜡金, so 金.
    """
    return NAYIN_NAMES[SEXAGENARY.index(pillar) // 2][-1]


def _true_seat(places: dict[str, str]) -> dict[str, str]:
    """For each phase, the one pillar on its place whose own 纳音 is that phase (金 at 巳: 辛巳, 白蜡金).
    """
    return {phase: next(p for p in SEXAGENARY if p[1] == branch and nayin_phase(p) == phase) for phase, branch in places.items()}


def _by_group(groups: tuple[str, ...], targets: str) -> dict[str, str]:
    """Each branch of a group mapped to that group's target."""
    return {branch: target for group, target in zip(groups, targets, strict=True) for branch in group}


# 禄 of each stem: the 禄神 table below, and the basis of 十恶大败.
STEM_LU = dict(zip(STEMS, '寅卯巳午巳午申酉亥子', strict=True))


def _lu_in_void() -> tuple[str, ...]:
    """十恶大败: 「六甲旬中十个日值、禄入空亡」, the days whose stem has its 禄 on one of the two branches their own
    甲 decade leaves out (甲辰: the 甲辰 decade lacks 寅卯, and the 禄 of 甲 is 寅). Exactly ten of the sixty.
    """
    def void(i: int) -> str:
        start = i - i % 10
        return BRANCH_ORDER[(start + 10) % 12] + BRANCH_ORDER[(start + 11) % 12]
    return tuple(p for i, p in enumerate(SEXAGENARY) if STEM_LU[p[0]] in void(i))


SHI_E_DA_BAI = _lu_in_void()
# 阴差阳错 as the 三命通会 lists the twelve days; 孤鸾 from its verse (木火逢蛇: 乙巳 丁巳, 金猪: 辛亥, 土猴: 戊申,
# 木虎: 甲寅; only pairs that exist in the sixty) and 「又丙午、戊午、壬子等日」.
YIN_CHA_YANG_CUO = ('丙子', '丁丑', '戊寅', '辛卯', '壬辰', '癸巳', '丙午', '丁未', '戊申', '辛酉', '壬戌', '癸亥')
GU_LUAN = ('乙巳', '丁巳', '辛亥', '戊申', '甲寅', '丙午', '戊午', '壬子')


# looks_at: which part of each pillar is compared with the table entry: its branch, its stem, either, the whole
# pillar (魁罡 and the other day-pillar stars, 学堂 and 词馆), or the whole hour pillar (金神, read from the day stem).
# bases: the natal values the table is read from, in the order they are tried.
RULES: tuple[dict[str, Any], ...] = (
    {'name': '天乙贵人', 'bases': ('day_stem', 'year_stem'), 'looks_at': 'branch',
     'table': {'甲': '丑未', '戊': '丑未', '庚': '丑未', '乙': '子申', '己': '子申', '丙': '亥酉', '丁': '亥酉',
               '辛': '寅午', '壬': '卯巳', '癸': '卯巳'},
     'rule': '甲戊庚见丑未，乙己见子申，丙丁见亥酉，辛见寅午，壬癸见卯巳；以日干、年干查四柱地支',
     'source': '《三命通会》卷三·论天乙贵人'},
    {'name': '禄神', 'bases': ('day_stem',), 'looks_at': 'branch',
     'table': STEM_LU,
     'rule': '甲禄寅，乙禄卯，丙戊禄巳，丁己禄午，庚禄申，辛禄酉，壬禄亥，癸禄子；以日干查',
     'source': '《三命通会》卷三·论十干禄'},
    {'name': '羊刃', 'bases': ('day_stem',), 'looks_at': 'branch',
     'table': {'甲': '卯', '丙': '午', '戊': '午', '庚': '酉', '壬': '子'},
     'rule': '五阳干有刃，在禄前一位：甲卯，丙戊午，庚酉，壬子；阴干不取；以日干查',
     'source': '《三命通会》卷三·论羊刃'},
    {'name': '驿马', 'bases': ('year_branch', 'day_branch'), 'looks_at': 'branch', 'table': _by_group(TRIADS, '寅申亥巳'),
     'rule': '申子辰马在寅，寅午戌马在申，巳酉丑马在亥，亥卯未马在巳；以年支、日支查',
     'source': '《三命通会》卷三·论驿马'},
    {'name': '咸池', 'bases': ('year_branch', 'day_branch'), 'looks_at': 'branch', 'table': _by_group(TRIADS, '酉卯午子'),
     'rule': '三合长生后一位（沐浴）：申子辰见酉，寅午戌见卯，巳酉丑见午，亥卯未见子，俗称桃花；以年支、日支查',
     'source': '《三命通会》卷二·论咸池'},
    {'name': '将星', 'bases': ('year_branch', 'day_branch'), 'looks_at': 'branch', 'table': _by_group(TRIADS, '子午酉卯'),
     'rule': '三合中位：申子辰见子，寅午戌见午，巳酉丑见酉，亥卯未见卯；以年支、日支查',
     'source': '《三命通会》卷二·论将星华盖'},
    {'name': '华盖', 'bases': ('year_branch', 'day_branch'), 'looks_at': 'branch', 'table': _by_group(TRIADS, '辰戌丑未'),
     'rule': '三合之库：申子辰见辰，寅午戌见戌，巳酉丑见丑，亥卯未见未；以年支、日支查',
     'source': '《三命通会》卷二·论将星华盖'},
    {'name': '劫煞', 'bases': ('year_branch', 'day_branch'), 'looks_at': 'branch', 'table': _by_group(TRIADS, '巳亥寅申'),
     'rule': '申子辰以巳，寅午戌以亥，巳酉丑以寅，亥卯未以申为劫煞；以年支、日支查',
     'source': '《三命通会》卷三·论劫煞亡神'},
    {'name': '亡神', 'bases': ('year_branch', 'day_branch'), 'looks_at': 'branch', 'table': _by_group(TRIADS, '亥巳申寅'),
     'rule': '申子辰以亥，寅午戌以巳，巳酉丑以申，亥卯未以寅为亡神；以年支、日支查',
     'source': '《三命通会》卷三·论劫煞亡神'},
    {'name': '孤辰', 'bases': ('year_branch',), 'looks_at': 'branch', 'table': _by_group(SEASONS, '巳申亥寅'),
     'rule': '寅卯辰见巳，巳午未见申，申酉戌见亥，亥子丑见寅；以年支查',
     'source': '《三命通会》卷三·论孤辰寡宿'},
    {'name': '寡宿', 'bases': ('year_branch',), 'looks_at': 'branch', 'table': _by_group(SEASONS, '丑辰未戌'),
     'rule': '寅卯辰见丑，巳午未见辰，申酉戌见未，亥子丑见戌；以年支查',
     'source': '《三命通会》卷三·论孤辰寡宿'},
    {'name': '天德贵人', 'bases': ('month_branch',), 'looks_at': 'stem_or_branch',
     'table': {'寅': '丁', '卯': '申', '辰': '壬', '巳': '辛', '午': '亥', '未': '甲', '申': '癸', '酉': '寅', '戌': '丙',
               '亥': '乙', '子': '巳', '丑': '庚'},
     # One literal: the interface translates whole strings.
     'rule': '正月丁，二月坤，三月壬，四月辛，五月乾，六月甲，七月癸，八月艮，九月丙，十月乙，十一月巽，十二月庚；坤乾艮巽按通行做法取申亥寅巳；以月支查四柱干支',
     'source': '《三命通会》卷三·论天月德（原文举正月丁、二月坤、三月壬、四月辛，其余各月按通行表）'},
    {'name': '月德贵人', 'bases': ('month_branch',), 'looks_at': 'stem', 'table': _by_group(TRIADS, '壬丙庚甲'),
     'rule': '寅午戌月丙，申子辰月壬，亥卯未月甲，巳酉丑月庚；以月支查四柱天干',
     'source': '《三命通会》卷三·论天月德'},
    {'name': '太极贵人', 'bases': ('day_stem', 'year_stem'), 'looks_at': 'branch',
     'table': {'甲': '子午', '乙': '子午', '丙': '卯酉', '丁': '卯酉', '戊': '申辰戌丑未', '己': '申辰戌丑未', '庚': '寅亥',
               '辛': '寅亥', '壬': '申巳', '癸': '申巳'},
     'rule': '甲乙见子午，丙丁见卯酉，戊己见申和辰戌丑未，庚辛见寅亥，壬癸见申巳；原文说各干「有始有终」，戊己「喜生乎申，得辰戌丑未为正库」，所以戊己也取申，今通行表戊己只取辰戌丑未；原文未写以哪一干查，这里同天乙贵人以日干、年干查四柱地支',
     'source': '《三命通会》卷三·论太极贵'},
    {'name': '金舆', 'bases': ('day_stem', 'year_stem'), 'looks_at': 'branch',
     'table': {'甲': '辰', '乙': '巳', '丙': '未', '丁': '申', '戊': '未', '己': '申', '庚': '戌', '辛': '亥', '壬': '丑', '癸': '寅'},
     'rule': '禄前二辰：甲辰，乙巳，丙戊未，丁己申，庚戌，辛亥，壬丑，癸寅；原文举甲子人禄在寅、辰为金舆，是以年干查，这里同天乙贵人以日干、年干查四柱地支；同章所引《八字金书》以驿马前二辰为金舆，这里不用',
     'source': '《三命通会》卷三·论金舆'},
    {'name': '学堂', 'bases': ('year_nayin',), 'looks_at': 'pillar', 'table': _true_seat(PHASE_BIRTH),
     'rule': '年命纳音五行的长生为学堂，正位要这一柱的纳音也属同一五行：金命见辛巳，木命见己亥，水命见甲申，火命见丙寅，土命见戊申（土随水长生于申）；查年柱以外各柱，年柱本身这里不算',
     'source': '《三命通会》卷三·论学堂词馆（原文举金命见辛巳，其余按「余以类推」）'},
    {'name': '词馆', 'bases': ('year_nayin',), 'looks_at': 'pillar', 'table': _true_seat(PHASE_OFFICE),
     'rule': '年命纳音五行的临官为词馆，正位要这一柱的纳音也属同一五行：金命见壬申，木命见庚寅，水命见癸亥，火命见乙巳，土命见丁亥；查年柱以外各柱，年柱本身这里不算',
     'source': '《三命通会》卷三·论学堂词馆（原文举金命见壬申，其余按「余以类推」）'},
    {'name': '红艳', 'bases': ('day_stem', 'year_stem'), 'looks_at': 'branch',
     'table': {'甲': '午', '乙': '午', '丙': '寅', '丁': '未', '戊': '子', '己': '辰', '庚': '戌', '辛': '酉', '壬': '巳', '癸': '申'},
     'rule': '甲乙见午，丙见寅，丁见未，戊见子，己见辰，庚见戌，辛见酉，壬见巳，癸见申；依原文，与《星学大成》红艳煞歌和今通行表的乙见申、戊见辰、壬见子不同；原文未写以哪一干查，这里同天乙贵人以日干、年干查四柱地支',
     'source': '《三命通会》卷三·论干支诸字杂犯神煞（桃花红艳煞）'},
    {'name': '天厨贵人', 'bases': ('day_stem', 'year_stem'), 'looks_at': 'branch',
     'table': {'甲': '巳', '乙': '午', '丙': '巳', '丁': '午', '戊': '申', '己': '酉', '庚': '亥', '辛': '子', '壬': '寅', '癸': '卯'},
     'rule': '甲丙见巳，乙丁见午，戊见申，己见酉，庚见亥，辛见子，壬见寅，癸见卯；歌诀用黄道十二宫名记位，这里按宫名与地支的通常对应读出（双女巳、狮子午、金牛酉、阴阳申、鱼腹即双鱼亥、天蝎卯、人马寅、宝瓶子），这一对应歌诀里没有写；歌诀也没写以哪一干查，这里同天乙贵人以日干、年干查四柱地支',
     'source': '《渊海子平》卷一（录文编号 4-8）歌诀「甲丙爱行双女游，乙丁狮子己金牛，戊坐阴阳庚鱼腹……癸用天蝎壬人马，辛到宝瓶禄自由」（据网上公开录文，未注明底本）'},
    {'name': '红鸾', 'bases': ('year_branch',), 'looks_at': 'branch',
     'table': {b: BRANCH_ORDER[(3 - i) % 12] for i, b in enumerate(BRANCH_ORDER)},
     'rule': '子年在卯，逆行十二支（丑年在寅，寅年在丑……亥年在辰）；以年支查',
     'source': '紫微斗数安星法，与本站紫微盘同表（已逐盘对照 iztro）；八字按立春年支查，紫微盘按农历年支，立春到春节之间出生的两处会差一支'},
    {'name': '天喜', 'bases': ('year_branch',), 'looks_at': 'branch',
     'table': {b: BRANCH_ORDER[(9 - i) % 12] for i, b in enumerate(BRANCH_ORDER)},
     'rule': '红鸾对宫：子年在酉，逆行十二支；以年支查',
     'source': '紫微斗数安星法，与本站紫微盘同表（已逐盘对照 iztro）；八字按立春年支查，紫微盘按农历年支，立春到春节之间出生的两处会差一支'},
    {'name': '魁罡', 'bases': ('day_pillar',), 'looks_at': 'pillar', 'table': {p: p for p in KUIGANG},
     'rule': '日柱为庚辰、壬辰、戊戌、庚戌',
     'source': '《三命通会》卷六·魁罡'},
    {'name': '十恶大败', 'bases': ('day_pillar',), 'looks_at': 'pillar', 'table': {p: p for p in SHI_E_DA_BAI},
     'rule': '日柱为甲辰、乙巳、丙申、丁亥、戊戌、己丑、庚辰、辛巳、壬申、癸亥：原文「六甲旬中十个日值、禄入空亡」，即日干之禄落在本旬空亡的十日；原文「命中犯者，当以日上见之为是，其余不论」，所以只看日柱；《渊海子平》歌诀此处列乙丑，按禄入空亡算应为己丑（乙禄在卯，乙丑在甲子旬，空戌亥；己禄在午，己丑在甲申旬，空午未），这里取己丑',
     'source': '《三命通会》卷三·论十恶大败；《渊海子平》卷一（均据网上公开录文，未注明底本）'},
    {'name': '阴差阳错', 'bases': ('day_pillar',), 'looks_at': 'pillar', 'table': {p: p for p in YIN_CHA_YANG_CUO},
     'rule': '日柱为丙子、丁丑、戊寅、辛卯、壬辰、癸巳、丙午、丁未、戊申、辛酉、壬戌、癸亥；只看日柱，卷十〈玉井奥诀〉也以日辰论；原文不分男女，有的软件按男女分作阴差、阳错两组，这里不分',
     'source': '《三命通会》卷三·总论诸神煞；卷十〈玉井奥诀〉（均据网上公开录文，未注明底本）'},
    {'name': '孤鸾', 'bases': ('day_pillar',), 'looks_at': 'pillar', 'table': {p: p for p in GU_LUAN},
     'rule': '日柱为乙巳、丁巳、辛亥、戊申、甲寅、丙午、戊午、壬子：歌诀「木火逢蛇……金猪……土猴木虎……」，木火逢蛇为乙巳、丁巳，金猪为辛亥，土猴为戊申，木虎为甲寅（只取六十甲子里有的干支），又「丙午、戊午、壬子等日」；只看日柱',
     'source': '《三命通会》卷三·总论诸神煞（孤鸾寡鹄煞）（据网上公开录文，未注明底本）'},
    {'name': '金神', 'bases': ('day_stem',), 'looks_at': 'hour_pillar', 'table': {'甲': ('乙丑', '己巳', '癸酉')},
     'rule': '甲日时柱为乙丑、己巳、癸酉：原文「止有三时，乃癸酉、己巳、乙丑」，「此格六甲日为主」，其后括注「己日亦可论，见卷九」，这里只标甲日；原文还论月令与火等成格条件，这里不评估，只标出时柱；以日干查时柱',
     'source': '《三命通会》卷六·金神；《渊海子平》卷二「夫金神者，止有三时，癸酉己巳乙丑」（均据网上公开录文，未注明底本）'},
)
RULE_BY_NAME = {rule['name']: rule for rule in RULES}


def natal_bases(pillars: dict[str, str]) -> dict[str, str]:
    """The natal values the tables are read from, keyed like ``RULES[...]['bases']``."""
    return {'day_stem': pillars['day'][0], 'year_stem': pillars['year'][0], 'day_branch': pillars['day'][1],
            'year_branch': pillars['year'][1], 'month_branch': pillars['month'][1], 'day_pillar': pillars['day'],
            'year_nayin': nayin_phase(pillars['year'])}


def stars_on(pillar: str, bases: dict[str, str], day_pillar: bool = False, year_pillar: bool = False,
             hour_pillar: bool = False) -> list[dict]:
    """The stars a pillar (natal, luck or year) carries, each with the natal values that place it there.

    魁罡, 十恶大败, 阴差阳错 and 孤鸾 belong to the day pillar itself, so they are only checked when ``day_pillar`` is
    true; 金神 belongs to the natal hour pillar (``hour_pillar``). 学堂 and 词馆 are read from the year's 纳音 and looked
    for on the other pillars, so the natal year pillar (``year_pillar``) is not one.
    """
    found = []
    for rule in RULES:
        if rule['looks_at'] == 'hour_pillar':
            basis = rule['bases'][0]
            if hour_pillar and pillar in rule['table'].get(bases[basis], ()):
                found.append({'name': rule['name'], 'by': [{'basis': basis, 'value': bases[basis]}]})
            continue
        if rule['looks_at'] == 'pillar':
            if rule['bases'] == ('day_pillar',):
                if day_pillar and pillar in rule['table']:
                    found.append({'name': rule['name'], 'by': [{'basis': 'day_pillar', 'value': pillar}]})
            elif not year_pillar and rule['table'].get(bases['year_nayin']) == pillar:
                found.append({'name': rule['name'], 'by': [{'basis': 'year_nayin', 'value': bases['year_nayin']}]})
            continue
        parts = {'branch': pillar[1], 'stem': pillar[0], 'stem_or_branch': pillar}[rule['looks_at']]
        by = [{'basis': basis, 'value': bases[basis]} for basis in rule['bases']
              if (target := rule['table'].get(bases[basis])) and any(part in target for part in parts)]
        if by:
            found.append({'name': rule['name'], 'by': by})
    return found


def natal_shensha(pillars: dict[str, str]) -> dict[str, list[dict]]:
    """Stars on each of the four natal pillars."""
    bases = natal_bases(pillars)
    return {key: stars_on(text, bases, key == 'day', key == 'year', key == 'hour') for key, text in pillars.items()}


def rule_notes(names) -> list[dict]:
    """How each named star is placed and where the rule comes from, in table order."""
    wanted = set(names)
    return [{'name': rule['name'], 'rule': rule['rule'], 'source': rule['source']} for rule in RULES if rule['name'] in wanted]
