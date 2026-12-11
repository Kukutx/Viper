"""Documented traditional lookup tables, without predictions.

There are multiple schools. FOUR_TRANSFORMATIONS uses the widely published
Quan-Shu / iztro-style natal-year table; never silently substitute another
school's table. Branch hidden stems are given in their conventional order.
"""
from __future__ import annotations

from .ganzhi import SEASONS, TRIADS

HIDDEN_STEMS = {
    '子': ('癸',), '丑': ('己', '癸', '辛'), '寅': ('甲', '丙', '戊'),
    '卯': ('乙',), '辰': ('戊', '乙', '癸'), '巳': ('丙', '戊', '庚'),
    '午': ('丁', '己'), '未': ('己', '丁', '乙'), '申': ('庚', '壬', '戊'),
    '酉': ('辛',), '戌': ('戊', '辛', '丁'), '亥': ('壬', '甲'),
}

NAYIN_NAMES = (
    '海中金', '炉中火', '大林木', '路旁土', '剑锋金', '山头火',
    '涧下水', '城头土', '白蜡金', '杨柳木', '泉中水', '屋上土',
    '霹雳火', '松柏木', '长流水', '沙中金', '山下火', '平地木',
    '壁上土', '金箔金', '佛灯火', '天河水', '大驿土', '钗钏金',
    '桑柘木', '大溪水', '沙中土', '天上火', '石榴木', '大海水',
)

FOUR_TYPES = ('化禄', '化权', '化科', '化忌')
FOUR_TRANSFORMATIONS = {
    '甲': ('廉贞', '破军', '武曲', '太阳'),
    '乙': ('天机', '天梁', '紫微', '太阴'),
    '丙': ('天同', '天机', '文昌', '廉贞'),
    '丁': ('太阴', '天同', '天机', '巨门'),
    '戊': ('贪狼', '太阴', '右弼', '天机'),
    '己': ('武曲', '贪狼', '天梁', '文曲'),
    '庚': ('太阳', '武曲', '太阴', '天同'),
    '辛': ('巨门', '太阳', '文曲', '文昌'),
    '壬': ('天梁', '紫微', '左辅', '武曲'),
    '癸': ('破军', '巨门', '太阴', '贪狼'),
}
TRANSFORMATION_SCHOOL = '全书系十干四化（iztro published table）'

# Traditional six pairings and clashes; tags express symbols, not success or failure.
BRANCH_HARMONY = {
    frozenset(p) for p in [('子','丑'),('寅','亥'),('卯','戌'),('辰','酉'),('巳','申'),('午','未')]
}
BRANCH_CLASH = {
    frozenset(p) for p in [('子','午'),('丑','未'),('寅','申'),('卯','酉'),('辰','戌'),('巳','亥')]
}

# 天干五合与地支三合局（传统标签，只标记，不作吉凶或匹配判断）。
STEM_COMBINATIONS = {
    frozenset(pair): name for pair, name in [
        (('甲','己'), '甲己合土'), (('乙','庚'), '乙庚合金'), (('丙','辛'), '丙辛合水'),
        (('丁','壬'), '丁壬合木'), (('戊','癸'), '戊癸合火'),
    ]
}
# The branch groups come from ganzhi; results list the three-harmony groups as 水 木 火 金.
_TRIAD_ELEMENT = dict(zip(TRIADS, ('水', '火', '金', '木'), strict=True))
BRANCH_TRIADS = tuple((group, _TRIAD_ELEMENT[group]) for group in (TRIADS[0], TRIADS[3], TRIADS[1], TRIADS[2]))
# 地支三会方与天干四冲（甲庚、乙辛、丙壬、丁癸），同样只作标签。
BRANCH_SEASONS = tuple(zip(SEASONS, ('木', '火', '金', '水'), strict=True))
STEM_CLASHES = {frozenset(p) for p in [('甲', '庚'), ('乙', '辛'), ('丙', '壬'), ('丁', '癸')]}
# 十二长生的长生位（地支序号，甲到癸）：甲亥、乙午、丙戊寅、丁己酉、庚巳、辛子、壬申、癸卯；阳干顺行、阴干逆行，
# 火土同宫。lunar_python 的 EightChar 地势用同一规则，scripts/eval_crosscheck.py 逐日对照。
GROWTH_START = (11, 6, 2, 9, 2, 9, 5, 0, 8, 3)

PALACE_TOPICS = {
    '命宫': '整体自我概念与传统命盘起点',
    '兄弟宫': '同辈、手足和同伴关系',
    '夫妻宫': '亲密关系及伴侣互动',
    '子女宫': '后辈、教养与创造性表达',
    '财帛宫': '资源与收支管理的象征主题',
    '疾厄宫': '身体、生活习惯的文化象征，不作医学判断',
    '迁移宫': '环境变更、流动和外部交流',
    '仆役宫': '朋友、社群与团队协作',
    '官禄宫': '学习、职业与公共角色',
    '田宅宫': '居住环境与家庭空间',
    '福德宫': '兴趣、休息与精神体验',
    '父母宫': '长辈、导师与支持网络',
}

# 传统十二地支六害及常见相刑有向配对（只标记，不作吉凶判断）。
BRANCH_HARM = {frozenset(pair) for pair in [
    ('子','未'),('丑','午'),('寅','巳'),('卯','辰'),('申','亥'),('酉','戌'),
]}
BRANCH_PUNISH = {
    ('寅','巳'),('巳','申'),('申','寅'), ('丑','戌'),('戌','未'),('未','丑'),
    ('子','卯'),('卯','子'),('辰','辰'),('午','午'),('酉','酉'),('亥','亥'),
}
