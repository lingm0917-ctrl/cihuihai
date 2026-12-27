from __future__ import annotations

import json
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_SCENES = PROJECT_ROOT / "public" / "assets" / "scenes"
MEDIA_SCENES = PROJECT_ROOT / "backend" / "media" / "scenes"
SEEDS_DIR = Path(__file__).resolve().parent

# 19 unique thematic Midnight Literary RPG chapter covers (16:9 dark indigo + warm amber focal accent)
THEMED_COVERS: list[tuple[str, str, str, str, str, str]] = [
    # (key, chapterId, accent, secondary, promptSummary, motifSvg)
    (
        "ch02_cover",
        "ch02_botany_flora",
        "#22C55E",
        "#F59E0B",
        "午夜玻璃植物温室穹顶与发光蕨类叶片（植物研究）",
        """
        <path d="M120 420 Q480 40 840 420" fill="none" stroke="#1E3A34" stroke-width="10"/>
        <path d="M220 420 Q480 110 740 420" fill="none" stroke="#22C55E" stroke-width="2" opacity="0.35"/>
        <path d="M480 120 L480 420 M310 195 L310 420 M650 195 L650 420" stroke="#1E293B" stroke-width="4" opacity="0.7"/>
        <path d="M260 460 Q320 300 420 260 Q370 360 350 460 Z" fill="#14532D" opacity="0.7"/>
        <path d="M680 460 Q620 290 520 250 Q570 355 595 460 Z" fill="#166534" opacity="0.65"/>
        <circle cx="480" cy="285" r="26" fill="#F59E0B" opacity="0.8"/>
        <circle cx="480" cy="285" r="54" fill="none" stroke="#FCD34D" stroke-width="1.5" opacity="0.45"/>
        """,
    ),
    (
        "ch03_cover",
        "ch03_wildlife_zoology",
        "#84CC16",
        "#F59E0B",
        "月光下的东非草原金合欢树剪影与远方篝火（动物保护）",
        """
        <circle cx="710" cy="145" r="56" fill="#FDE68A" opacity="0.22"/>
        <circle cx="710" cy="145" r="34" fill="#F59E0B" opacity="0.7"/>
        <path d="M0 390 Q240 355 480 378 Q720 398 960 365 L960 540 L0 540 Z" fill="#0D1626"/>
        <path d="M290 375 L290 255 M290 278 L230 235 M290 272 L355 232" stroke="#090F1C" stroke-width="9" stroke-linecap="round"/>
        <ellipse cx="295" cy="222" rx="115" ry="28" fill="#13221D" stroke="#84CC16" stroke-width="1.2" opacity="0.85"/>
        <circle cx="565" cy="378" r="8" fill="#F59E0B" opacity="0.85"/>
        """,
    ),
    (
        "ch04_cover",
        "ch04_space_exploration",
        "#818CF8",
        "#F59E0B",
        "木卫二冰壳轨道深空哨站与巨大木星条纹（太空探索）",
        """
        <circle cx="670" cy="200" r="145" fill="#1E1B4B" stroke="#818CF8" stroke-width="2" opacity="0.75"/>
        <path d="M535 168 Q670 198 805 162 M528 210 Q670 242 812 205 M548 252 Q670 278 790 248" fill="none" stroke="#F59E0B" stroke-width="6" opacity="0.32"/>
        <ellipse cx="320" cy="310" rx="220" ry="52" fill="none" stroke="#38BDF8" stroke-width="1.5" stroke-dasharray="8 8" opacity="0.5"/>
        <rect x="260" y="294" width="68" height="16" rx="4" fill="#1E293B" stroke="#F59E0B" stroke-width="1.8"/>
        <rect x="210" y="298" width="42" height="8" fill="#38BDF8" opacity="0.6"/>
        <rect x="336" y="298" width="42" height="8" fill="#38BDF8" opacity="0.6"/>
        <circle cx="294" cy="302" r="5" fill="#FCD34D"/>
        <g fill="#E2E8F0" opacity="0.7"><circle cx="120" cy="90" r="2"/><circle cx="230" cy="140" r="1.5"/><circle cx="410" cy="75" r="2"/><circle cx="170" cy="220" r="1.5"/><circle cx="860" cy="90" r="2"/></g>
        """,
    ),
    (
        "ch07_cover",
        "ch07_culture_history",
        "#D97706",
        "#F59E0B",
        "闭馆后的伦敦大英博物馆穹顶展厅与暖光玻璃文物柜（文化历史）",
        """
        <path d="M180 390 L180 210 Q480 55 780 210 L780 390" fill="none" stroke="#334155" stroke-width="8"/>
        <g stroke="#1E293B" stroke-width="12">
          <line x1="250" y1="220" x2="250" y2="395"/><line x1="350" y1="190" x2="350" y2="395"/>
          <line x1="610" y1="190" x2="610" y2="395"/><line x1="710" y1="220" x2="710" y2="395"/>
        </g>
        <rect x="420" y="255" width="120" height="145" rx="6" fill="#0F172A" stroke="#F59E0B" stroke-width="2" opacity="0.9"/>
        <rect x="444" y="290" width="72" height="52" rx="4" fill="#F59E0B" opacity="0.25" stroke="#FCD34D" stroke-width="1.5"/>
        <polygon points="480,140 410,255 550,255" fill="#F59E0B" opacity="0.14"/>
        """,
    ),
    (
        "ch08_cover",
        "ch08_language_evolution",
        "#A78BFA",
        "#F59E0B",
        "古典密码破译室与发光象形石碑剪影（语言演化）",
        """
        <rect x="355" y="105" width="250" height="310" rx="18" fill="#131B2E" stroke="#A78BFA" stroke-width="2" opacity="0.85"/>
        <g stroke="#F59E0B" stroke-width="2.2" opacity="0.65" stroke-linecap="round">
          <line x1="395" y1="165" x2="565" y2="165"/><line x1="395" y1="205" x2="525" y2="205"/>
          <line x1="395" y1="245" x2="555" y2="245"/><line x1="395" y1="285" x2="495" y2="285"/>
          <line x1="395" y1="325" x2="540" y2="325"/>
        </g>
        <circle cx="545" cy="285" r="34" fill="none" stroke="#FCD34D" stroke-width="2.5" opacity="0.8"/>
        <line x1="570" y1="310" x2="615" y2="355" stroke="#FCD34D" stroke-width="5" stroke-linecap="round"/>
        """,
    ),
    (
        "ch09_cover",
        "ch09_leisure_sports",
        "#FB923C",
        "#10B981",
        "夜场灯光球场看台与聚光灯束（娱乐运动）",
        """
        <polygon points="150,55 430,360 270,360" fill="#F59E0B" opacity="0.12"/>
        <polygon points="810,55 690,360 530,360" fill="#FB923C" opacity="0.12"/>
        <rect x="190" y="315" width="580" height="120" rx="10" fill="#0F2922" stroke="#10B981" stroke-width="2" opacity="0.8"/>
        <line x1="480" y1="315" x2="480" y2="435" stroke="#E2E8F0" stroke-width="2" opacity="0.65"/>
        <circle cx="480" cy="375" r="38" fill="none" stroke="#E2E8F0" stroke-width="2" opacity="0.5"/>
        <circle cx="150" cy="55" r="10" fill="#FDE68A"/><circle cx="810" cy="55" r="10" fill="#FDE68A"/>
        """,
    ),
    (
        "ch10_cover",
        "ch10_materials_objects",
        "#94A3B8",
        "#F59E0B",
        "午夜工匠修复工作台与精密齿轮机械（物品材料）",
        """
        <circle cx="410" cy="255" r="78" fill="none" stroke="#94A3B8" stroke-width="10" stroke-dasharray="18 12" opacity="0.55"/>
        <circle cx="410" cy="255" r="36" fill="#0F172A" stroke="#F59E0B" stroke-width="3"/>
        <circle cx="555" cy="290" r="52" fill="none" stroke="#F59E0B" stroke-width="8" stroke-dasharray="14 10" opacity="0.65"/>
        <circle cx="555" cy="290" r="20" fill="#0F172A" stroke="#CBD5E1" stroke-width="2.5"/>
        <rect x="180" y="380" width="600" height="16" rx="4" fill="#1E293B"/>
        """,
    ),
    (
        "ch11_cover",
        "ch11_fashion_trends",
        "#F472B6",
        "#F59E0B",
        "午夜米兰秀场聚光灯 T 台与霓虹幕布（时尚潮流）",
        """
        <polygon points="390,175 570,175 760,540 200,540" fill="#16192E" stroke="#F472B6" stroke-width="2" opacity="0.85"/>
        <polygon points="480,40 310,490 650,490" fill="#F59E0B" opacity="0.11"/>
        <line x1="480" y1="175" x2="480" y2="540" stroke="#FCD34D" stroke-width="1.5" stroke-dasharray="10 10" opacity="0.55"/>
        <circle cx="480" cy="145" r="24" fill="none" stroke="#F472B6" stroke-width="2" opacity="0.7"/>
        """,
    ),
    (
        "ch12_cover",
        "ch12_diet_health",
        "#34D399",
        "#F59E0B",
        "深夜温暖厨房料理台与冒着热气的玻璃器具（饮食健康）",
        """
        <ellipse cx="480" cy="365" rx="220" ry="30" fill="#13262F" stroke="#34D399" stroke-width="1.8" opacity="0.75"/>
        <path d="M385 350 Q480 420 575 350 Z" fill="#1E293B" stroke="#F59E0B" stroke-width="2"/>
        <path d="M445 315 Q435 280 452 250 M485 310 Q475 270 495 235 M520 318 Q512 285 526 260" fill="none" stroke="#FDE68A" stroke-width="2.5" stroke-linecap="round" opacity="0.55"/>
        <circle cx="670" cy="335" r="28" fill="#14532D" stroke="#34D399" stroke-width="2" opacity="0.8"/>
        """,
    ),
    (
        "ch13_cover",
        "ch13_architecture",
        "#EAB308",
        "#38BDF8",
        "夜色中的建筑设计蓝图桌与发光高塔剪影（建筑场所）",
        """
        <g stroke="#38BDF8" stroke-width="1" opacity="0.22">
          <line x1="160" y1="120" x2="800" y2="120"/><line x1="160" y1="220" x2="800" y2="220"/>
          <line x1="160" y1="320" x2="800" y2="320"/><line x1="320" y1="80" x2="320" y2="420"/>
          <line x1="480" y1="80" x2="480" y2="420"/><line x1="640" y1="80" x2="640" y2="420"/>
        </g>
        <path d="M360 410 L360 190 L480 110 L600 190 L600 410 Z" fill="#131D33" stroke="#EAB308" stroke-width="2.5"/>
        <rect x="445" y="275" width="70" height="135" fill="#0B1020" stroke="#F59E0B" stroke-width="2"/>
        """,
    ),
    (
        "ch14_cover",
        "ch14_transport_travel",
        "#06B6D4",
        "#F59E0B",
        "雨夜欧洲火车站台暖灯与夜行快车流光（交通旅行）",
        """
        <polygon points="440,210 520,210 780,540 180,540" fill="#0D1628"/>
        <line x1="460" y1="210" x2="275" y2="540" stroke="#06B6D4" stroke-width="3" opacity="0.55"/>
        <line x1="500" y1="210" x2="685" y2="540" stroke="#06B6D4" stroke-width="3" opacity="0.55"/>
        <rect x="415" y="165" width="130" height="82" rx="16" fill="#162238" stroke="#F59E0B" stroke-width="2.5"/>
        <circle cx="448" cy="218" r="10" fill="#FDE68A"/><circle cx="512" cy="218" r="10" fill="#FDE68A"/>
        """,
    ),
    (
        "ch15_cover",
        "ch15_government_policy",
        "#6366F1",
        "#F59E0B",
        "夜色中的古典议会市政厅穹顶与石柱（国家政府）",
        """
        <path d="M330 220 Q480 95 630 220 Z" fill="#17203A" stroke="#6366F1" stroke-width="2.5"/>
        <rect x="260" y="220" width="440" height="22" fill="#1E293B" stroke="#F59E0B" stroke-width="1.5"/>
        <g fill="#1E293B" stroke="#475569" stroke-width="1.5">
          <rect x="295" y="242" width="28" height="150"/><rect x="385" y="242" width="28" height="150"/>
          <rect x="547" y="242" width="28" height="150"/><rect x="637" y="242" width="28" height="150"/>
        </g>
        <rect x="442" y="275" width="76" height="117" fill="#F59E0B" opacity="0.22" stroke="#FCD34D" stroke-width="2"/>
        """,
    ),
    (
        "ch16_cover",
        "ch16_society_economy",
        "#F59E0B",
        "#10B981",
        "伦敦金融城雨夜摩天楼剪影与琥珀交易走势曲线（社会经济）",
        """
        <g fill="#0E172A" stroke="#1E293B" stroke-width="2">
          <rect x="120" y="185" width="76" height="260"/><rect x="220" y="130" width="90" height="315"/>
          <rect x="345" y="160" width="84" height="285"/><rect x="530" y="110" width="96" height="335"/>
          <rect x="655" y="170" width="82" height="275"/><rect x="765" y="210" width="74" height="235"/>
        </g>
        <polyline points="110,360 245,320 355,345 480,245 605,275 745,165 860,185" fill="none" stroke="#F59E0B" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="745" cy="165" r="9" fill="#10B981" stroke="#FDE68A" stroke-width="2.5"/>
        """,
    ),
    (
        "ch17_cover",
        "ch17_law_crime",
        "#EF4444",
        "#F59E0B",
        "午夜复古法庭木质天平与暖灯剪影（法律法规）",
        """
        <line x1="480" y1="120" x2="480" y2="395" stroke="#F59E0B" stroke-width="5"/>
        <line x1="320" y1="175" x2="640" y2="175" stroke="#F59E0B" stroke-width="4"/>
        <path d="M320 175 L275 280 L365 280 Z M640 175 L595 280 L685 280 Z" fill="none" stroke="#CBD5E1" stroke-width="2" opacity="0.75"/>
        <path d="M265 280 Q320 315 375 280 Z M585 280 Q640 315 695 280 Z" fill="#F59E0B" opacity="0.45"/>
        <rect x="410" y="388" width="140" height="16" rx="6" fill="#1E293B" stroke="#F59E0B" stroke-width="1.5"/>
        """,
    ),
    (
        "ch18_cover",
        "ch18_conflict_security",
        "#F43F5E",
        "#F59E0B",
        "战略指挥室战术雷达圆盘与地形等高线（沙场争锋）",
        """
        <circle cx="480" cy="265" r="148" fill="#0D1527" stroke="#F43F5E" stroke-width="2" opacity="0.7"/>
        <circle cx="480" cy="265" r="102" fill="none" stroke="#334155" stroke-width="1.5" stroke-dasharray="6 6"/>
        <circle cx="480" cy="265" r="54" fill="none" stroke="#F59E0B" stroke-width="2" opacity="0.75"/>
        <path d="M480 265 L585 170" stroke="#F59E0B" stroke-width="3" stroke-linecap="round"/>
        <circle cx="540" cy="212" r="6" fill="#F43F5E"/><circle cx="425" cy="305" r="5" fill="#10B981"/>
        """,
    ),
    (
        "ch19_cover",
        "ch19_social_roles",
        "#EC4899",
        "#F59E0B",
        "夜色中温暖亮灯的英伦联排公寓窗户（社会角色）",
        """
        <rect x="195" y="110" width="570" height="330" rx="10" fill="#13192D" stroke="#334155" stroke-width="2"/>
        <g fill="#F59E0B" opacity="0.55">
          <rect x="245" y="155" width="76" height="92" rx="6"/>
          <rect x="442" y="155" width="76" height="92" rx="6" opacity="0.85"/>
          <rect x="638" y="155" width="76" height="92" rx="6" opacity="0.35"/>
          <rect x="342" y="285" width="76" height="92" rx="6" opacity="0.75"/>
          <rect x="542" y="285" width="76" height="92" rx="6" fill="#EC4899" opacity="0.38"/>
        </g>
        """,
    ),
    (
        "ch20_cover",
        "ch20_behavior_actions",
        "#14B8A6",
        "#F59E0B",
        "行为心理观察镜室与交错光影路径（行为动作）",
        """
        <circle cx="380" cy="255" r="95" fill="none" stroke="#14B8A6" stroke-width="2.5" opacity="0.65"/>
        <circle cx="580" cy="255" r="95" fill="none" stroke="#F59E0B" stroke-width="2.5" opacity="0.65"/>
        <path d="M445 186 Q480 255 445 324 M515 186 Q480 255 515 324" fill="none" stroke="#FDE68A" stroke-width="2" opacity="0.7"/>
        <circle cx="480" cy="255" r="14" fill="#F59E0B"/>
        """,
    ),
    (
        "ch21_cover",
        "ch21_mind_wellness",
        "#2DD4BF",
        "#F59E0B",
        "宁静午夜疗愈诊室窗景与平缓心电波纹（身心健康）",
        """
        <path d="M120 275 L340 275 L385 185 L435 345 L485 215 L525 275 L840 275" fill="none" stroke="#2DD4BF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>
        <circle cx="485" cy="215" r="8" fill="#F59E0B"/>
        <circle cx="480" cy="265" r="140" fill="none" stroke="#2DD4BF" stroke-width="1.2" opacity="0.25"/>
        """,
    ),
    (
        "ch22_cover",
        "ch22_time_logic",
        "#C084FC",
        "#F59E0B",
        "午夜古钟楼巨大发光表盘与星轨刻度（时间逻辑）",
        """
        <circle cx="480" cy="255" r="152" fill="#11172B" stroke="#C084FC" stroke-width="3" opacity="0.85"/>
        <circle cx="480" cy="255" r="126" fill="none" stroke="#F59E0B" stroke-width="2" stroke-dasharray="6 14" opacity="0.75"/>
        <line x1="480" y1="255" x2="480" y2="148" stroke="#FDE68A" stroke-width="5" stroke-linecap="round"/>
        <line x1="480" y1="255" x2="555" y2="288" stroke="#C084FC" stroke-width="4" stroke-linecap="round"/>
        <circle cx="480" cy="255" r="11" fill="#F59E0B"/>
        """,
    ),
]


def render_svg(accent: str, secondary: str, motif: str) -> str:
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#070C19"/>
      <stop offset="55%" stop-color="#131E36"/>
      <stop offset="100%" stop-color="#0B1020"/>
    </linearGradient>
    <radialGradient id="g1" cx="55%" cy="42%" r="48%">
      <stop offset="0%" stop-color="{accent}" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#0B1020" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g2" cx="30%" cy="65%" r="44%">
      <stop offset="0%" stop-color="{secondary}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#0B1020" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="vig" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0B1020" stop-opacity="0.18"/>
      <stop offset="68%" stop-color="#0B1020" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#0B1020" stop-opacity="0.95"/>
    </linearGradient>
  </defs>
  <rect width="960" height="540" fill="url(#bg)"/>
  <rect width="960" height="540" fill="url(#g1)"/>
  <rect width="960" height="540" fill="url(#g2)"/>
  {motif}
  <rect width="960" height="540" fill="url(#vig)"/>
</svg>
"""


def main() -> None:
    PUBLIC_SCENES.mkdir(parents=True, exist_ok=True)
    MEDIA_SCENES.mkdir(parents=True, exist_ok=True)

    # Copy existing ch06_cyber_lockdown.svg into backend media dir as well
    lockdown_svg = PUBLIC_SCENES / "ch06_cyber_lockdown.svg"
    if lockdown_svg.exists():
        (MEDIA_SCENES / "ch06_cyber_lockdown.svg").write_text(
            lockdown_svg.read_text(encoding="utf-8"), encoding="utf-8"
        )

    # Remove old redundant .jpg/.svg files that have been upgraded to .webp paintings
    for stale in ("ch01_polar_camp.jpg", "ch01_polar_chasm.jpg", "ch05_campus_library.jpg", "ch05_campus_cafe.svg", "ch06_cyber_lab.svg"):
        p = PUBLIC_SCENES / stale
        if p.exists():
            p.unlink()

    manifest = [
        {
            "key": "ch01_polar_camp",
            "chapterId": "ch01_nature_geography",
            "url": "/assets/scenes/ch01_polar_camp.webp",
            "mediaUrl": "/media/scenes/ch01_polar_camp.webp",
            "promptSummary": "极光下的午夜极地营地帐篷与暖色营火（开场/探索/平静氛围）",
            "moodAffinity": "neutral",
            "fallbackGradient": "radial-gradient(circle at 65% 30%, rgba(16,185,129,0.28), transparent 55%), linear-gradient(160deg, #132238 0%, #0B1020 100%)",
        },
        {
            "key": "ch01_polar_chasm",
            "chapterId": "ch01_nature_geography",
            "url": "/assets/scenes/ch01_polar_chasm.webp",
            "mediaUrl": "/media/scenes/ch01_polar_chasm.webp",
            "promptSummary": "暴风雪中的冰川裂缝与提灯探险者（危机/紧张抉择氛围）",
            "moodAffinity": "tense",
            "fallbackGradient": "radial-gradient(circle at 50% 40%, rgba(56,189,248,0.24), transparent 55%), linear-gradient(160deg, #0F1D33 0%, #090D1A 100%)",
        },
        {
            "key": "ch05_campus_library",
            "chapterId": "ch05_education_campus",
            "url": "/assets/scenes/ch05_campus_library.webp",
            "mediaUrl": "/media/scenes/ch05_campus_library.webp",
            "promptSummary": "午夜伦敦高校哥特式图书馆与暖黄台灯书桌（校园开场/学术氛围）",
            "moodAffinity": "neutral",
            "fallbackGradient": "radial-gradient(circle at 60% 35%, rgba(245,158,11,0.28), transparent 55%), linear-gradient(160deg, #1E1B2E 0%, #0B1020 100%)",
        },
        {
            "key": "ch05_campus_cafe",
            "chapterId": "ch05_education_campus",
            "url": "/assets/scenes/ch05_campus_cafe.webp",
            "mediaUrl": "/media/scenes/ch05_campus_cafe.webp",
            "promptSummary": "雨夜伦敦街角暖灯咖啡馆靠窗卡座与笔记本电脑（轻松吐槽/赶稿高潮）",
            "moodAffinity": "relief",
            "fallbackGradient": "radial-gradient(circle at 35% 40%, rgba(245,158,11,0.3), transparent 55%), linear-gradient(160deg, #1F1D2C 0%, #0C1120 100%)",
        },
        {
            "key": "ch06_cyber_lab",
            "chapterId": "ch06_tech_innovation",
            "url": "/assets/scenes/ch06_cyber_lab.webp",
            "mediaUrl": "/media/scenes/ch06_cyber_lab.webp",
            "promptSummary": "雨夜深蓝地下 AI 观测实验室与琥珀全息投影（悬疑开场/调查线索）",
            "moodAffinity": "clue",
            "fallbackGradient": "radial-gradient(circle at 75% 25%, rgba(245,158,11,0.24), transparent 50%), linear-gradient(160deg, #111A2E 0%, #080C18 100%)",
        },
        {
            "key": "ch06_cyber_lockdown",
            "chapterId": "ch06_tech_innovation",
            "url": "/assets/scenes/ch06_cyber_lockdown.svg",
            "mediaUrl": "/media/scenes/ch06_cyber_lockdown.svg",
            "promptSummary": "封锁中的暗黑服务器走廊与琥珀警报光带（倒计时/密室解谜氛围）",
            "moodAffinity": "tense",
            "fallbackGradient": "radial-gradient(circle at 50% 60%, rgba(244,63,94,0.2), transparent 50%), linear-gradient(160deg, #16142A 0%, #0B0E1B 100%)",
        },
    ]

    for key, chapter_id, accent, secondary, summary, motif in THEMED_COVERS:
        svg_text = render_svg(accent, secondary, motif)
        for dst in (PUBLIC_SCENES, MEDIA_SCENES):
            (dst / f"{key}.svg").write_text(svg_text, encoding="utf-8")
        manifest.append(
            {
                "key": key,
                "chapterId": chapter_id,
                "url": f"/assets/scenes/{key}.svg",
                "mediaUrl": f"/media/scenes/{key}.svg",
                "promptSummary": summary,
                "moodAffinity": "neutral",
                "fallbackGradient": f"radial-gradient(circle at 60% 35%, {accent}38, transparent 55%), linear-gradient(160deg, #152036 0%, #0B1020 100%)",
            }
        )

    (SEEDS_DIR / "scenes_25.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"Generated {len(THEMED_COVERS)} themed chapter covers; total registered scenes: {len(manifest)}")


if __name__ == "__main__":
    main()
