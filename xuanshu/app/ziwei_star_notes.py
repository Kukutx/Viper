"""What the 紫微斗数全书 says each star is: its five phase, dipper, transformed nature (化气) and what it governs.

The fields are read from 卷二〈论诸星分属南北斗化吉凶并分属五行〉 as written, with what 卷一〈诸星问答论〉 says of the same
star where it differs. Both chapters were read in a public online transcription that names no printed edition, and
every note says so; the quoted lines keep the transcription's own characters (traditional, with … where it is cut).

Only what the two chapters state is listed. Neither gives a yin-yang polarity, so none is listed; 紫微 is 化帝座 as
the text says (not the 化尊 of later books); 七杀 has no 化气 term. 天马, 地空 and 地劫 get no note: neither chapter
gives them a phase. 左辅 and 右弼 take their phase from the verse in 卷一, because their line in the transcribed 卷二 is
garbled. These are labels from a classical text, not readings of a chart: no note says anything about a person.
"""
from __future__ import annotations

from copy import deepcopy

JUAN2 = '卷二〈论诸星分属南北斗化吉凶并分属五行〉'
JUAN1 = '卷一〈诸星问答论〉'
SOURCE = '《紫微斗数全书》，据网上公开录文（未注明底本）'
# One literal: the interface translates whole strings.
BASIS = '星曜说明照录《紫微斗数全书》卷二〈论诸星分属南北斗化吉凶并分属五行〉所写的五行、南北斗、化气与所主（左辅、右弼在卷二录文里那一句文字错乱，取卷一歌诀），附卷一〈诸星问答论〉的说法和不同处；引文照网上公开录文的用字（未注明底本）。两章都没写阴阳，这里不列。只是文献对照，不断吉凶'
GARBLED = '卷二录文这一句文字错乱，这里不用；五行取卷一歌诀'
HUO_ZHU = '卷一五行作火金'

# The structured fields, as the chapter words them: (element, dipper, star class, 化气, what it governs, chapter of
# these fields and of the quoted line, difference in 卷一 or a remark). None where the chapter says nothing. Where a
# difference repeats 卷一's own words it puts them in 「」 in the transcription's characters, as the quoted lines are.
FIELDS = {
    '紫微': ('土', '南北斗', '中天星', '化帝座', '为官禄主', JUAN2, '卷一作「主掌造化樞機」'),
    '天机': ('木', '南斗', None, '化善', '为兄弟主', JUAN2, None),
    '太阳': ('火', '南北斗', None, '化贵', '为官禄主', JUAN2, '卷一作化贵、化禄'),
    '武曲': ('金', '北斗', None, '化财', '为财帛主', JUAN2, None),
    '天同': ('水金', '南斗', None, '化福', '为福德主', JUAN2, '卷一五行作水'),
    '廉贞': ('火', '北斗', None, '化杀囚', '在官禄为官禄主，在身命为次桃花', JUAN2, '卷一化气作「化囚為殺」'),
    '天府': ('土', '南斗', None, '化令星', '为财帛田宅主', JUAN2, '卷一作「為財帛之主宰」'),
    '太阴': ('水', '南北斗', None, '化富', '为财帛田宅主', JUAN2, '卷一作为田宅主'),
    '贪狼': ('水木', '北斗', None, '化桃花杀', '主祸福', JUAN2, '卷一五行作水，化气作桃花'),
    '巨门': ('水', '北斗', None, '化暗', '主是非', JUAN2, '卷一五行作水、金'),
    '天相': ('水', '南斗', None, '化印', '为官禄主', JUAN2, '卷一作「為司爵之宿」'),
    '天梁': ('土', '南斗', None, '化荫', '主寿星', JUAN2, '卷一化气作荫、福寿'),
    '七杀': ('火金', '南斗', '降星', None, None, JUAN2, None),
    '破军': ('水', '北斗', None, '化耗', '司夫妻子女奴仆', JUAN2, None),
    '文昌': ('金', '南北斗', None, None, '司科甲，乃文魁之首', JUAN2, None),
    '文曲': ('水', '北斗', None, None, '主科甲', JUAN2, None),
    '左辅': ('土', None, None, None, None, JUAN1, GARBLED),
    '右弼': ('水', None, None, None, None, JUAN1, GARBLED),
    '天魁': ('火', None, None, None, None, JUAN2, None),
    '天钺': ('火', None, None, None, None, JUAN2, None),
    '禄存': ('土', '北斗', None, None, '司爵贵寿星', JUAN2, None),
    '擎羊': ('金', '北斗', '浮星', '化刑', None, JUAN2, HUO_ZHU),
    '陀罗': ('金', '北斗', '助星', '化忌', None, JUAN2, HUO_ZHU),
    '火星': ('火', '南斗', '助星', None, None, JUAN2, None),
    '铃星': ('火', '南斗', '助星', None, None, JUAN2, None),
    '化禄': ('土', None, None, None, None, JUAN2, None),
    '化权': ('木', None, None, None, None, JUAN2, None),
    '化科': ('水', None, None, None, None, JUAN2, None),
    '化忌': ('水', None, None, None, None, JUAN2, None),
}
# i18n: quoted original text, shown as written in every language
# The quoted lines, as transcribed: (the line the fields come from, what 卷一 says, or None).
QUOTES = {
    '紫微': ('紫微屬土，中天星，南北斗化帝座，為官祿主。', '紫微屬土，乃中天之尊星為帝座，主掌造化樞機'),
    '天机': ('天機屬木，南斗化善，為兄弟主。', '天機屬木，南斗第三益算之善星也。後化氣曰善'),
    '太阳': ('太陽屬火，南北斗化貴，為官祿主。', '太陽星屬火，日之精也…後化貴化祿'),
    '武曲': ('武曲屬金，北斗化財，為財帛主。', '武曲北斗第六星，屬金，乃財帛宮主。'),
    '天同': ('天同屬水金，南斗化福，為福德主。', '天同星屬水…為福德宮之主宰'),
    '廉贞': ('廉真屬火，北斗化殺囚，在官祿為官祿主，在身命為次桃花。', '廉貞屬火，北斗第五星也…化囚為殺'),
    '天府': ('天府屬土，南斗化令星，為財帛田宅主。', '天府屬土，南斗主令第一星也。為財帛之主宰'),
    '太阴': ('太陰屬水，南北斗化富，為財帛田宅主。', '太陰乃水之精，為田宅主，化富'),
    '贪狼': ('貪狼屬水木，北斗化桃花殺，主禍福。', '屬水，化氣為桃花'),
    '巨门': ('巨門屬水，北斗化暗，主是非。', '巨門屬水、金…化氣為暗'),
    '天相': ('天相屬水，南斗化印，為官祿主。', '為司爵之宿，化氣曰印'),
    '天梁': ('天梁屬土，南斗化蔭，主壽星。', '司壽，化氣為蔭、為福壽'),
    '七杀': ('七殺屬火金，南斗降星，遇帝為權。', '屬火、金。乃斗中之上將'),
    '破军': ('破軍屬水，北斗化耗，司夫妻子女奴僕。', '故化氣曰耗'),
    '文昌': ('文昌屬金，南北斗，司科甲，乃文魁之首', '文昌主科甲'),
    '文曲': ('文曲屬水，北斗，主科甲', '文曲屬水，北斗第四星也，主科甲文車之宿'),
    '左辅': ('左輔原屬土', None),
    '右弼': ('右弼水為根', None),
    '天魁': ('魁鉞二星，屬火', '魁鉞斗中司科之星'),
    '天钺': ('魁鉞二星，屬火', '魁鉞斗中司科之星'),
    '禄存': ('祿存屬土，北斗，司爵貴壽星', '祿存北斗第三星…主人貴爵，掌人壽基'),
    '擎羊': ('擎羊屬金，北斗浮星化刑', '擎羊陀羅二星屬火金…羊化氣曰刑'),
    '陀罗': ('陀羅屬金，北斗助星化忌', '擎羊陀羅二星屬火金…陀化氣曰忌'),
    '火星': ('…屬火，南斗助星', None),
    '铃星': ('…屬火，南斗助星', None),
    '化禄': ('化祿屬土', '祿為福德之神'),
    '化权': ('化權屬木', '權星掌判生殺之神'),
    '化科': ('化科屬水', '科星…主掌文墨之星'),
    '化忌': ('化忌屬水', '忌為多管之神'),
}
# i18n: end of quoted original text


def _note(star: str) -> dict:
    element, dipper, star_class, transform, governs, chapter, aside = FIELDS[star]
    line, qa = QUOTES[star]
    return {
        'star': star, 'element': element, 'dipper': dipper, 'star_class': star_class, 'transform': transform,
        'governs': governs, 'chapter': chapter, 'quote': line,
        # 左辅 and 右弼 are read from 卷一 itself: their remark explains why, and there is no second line to compare.
        'qa': {'chapter': JUAN1, 'quote': qa, 'difference': aside} if qa else None,
        'remark': aside if chapter == JUAN1 else None,
        'source': SOURCE,
    }


STAR_NOTES = {star: _note(star) for star in FIELDS}


def notes_for(stars) -> list[dict]:
    """The notes for the named stars (and transformation types such as Hua Lu), in the order given, each once.

    Each note is a copy, so a caller that changes its result cannot change STAR_NOTES for later calls.
    """
    seen, out = set(), []
    for star in stars:
        if star in STAR_NOTES and star not in seen:
            seen.add(star)
            out.append(deepcopy(STAR_NOTES[star]))
    return out
