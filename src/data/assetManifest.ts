import { ManifestAssetResolver, type SceneAssetEntry } from "../adapters/assetResolver";

export const SCENE_ASSETS: SceneAssetEntry[] = [
  {
    key: "ch01_polar_camp",
    chapterId: "ch01_nature_geography",
    url: "/assets/scenes/ch01_polar_camp.webp",
    promptSummary: "极光下的午夜极地营地帐篷与暖色营火（开场/探索/平静氛围）",
    moodAffinity: "neutral",
    fallbackGradient:
      "radial-gradient(circle at 65% 30%, rgba(16,185,129,0.28), transparent 55%), linear-gradient(160deg, #132238 0%, #0B1020 100%)"
  },
  {
    key: "ch01_polar_chasm",
    chapterId: "ch01_nature_geography",
    url: "/assets/scenes/ch01_polar_chasm.webp",
    promptSummary: "暴风雪中的冰川裂缝与提灯探险者（危机/紧张抉择氛围）",
    moodAffinity: "tense",
    fallbackGradient:
      "radial-gradient(circle at 50% 40%, rgba(56,189,248,0.24), transparent 55%), linear-gradient(160deg, #0F1D33 0%, #090D1A 100%)"
  },
  {
    key: "ch05_campus_library",
    chapterId: "ch05_education_campus",
    url: "/assets/scenes/ch05_campus_library.webp",
    promptSummary: "午夜伦敦高校哥特式图书馆与暖黄台灯书桌（校园开场/学术氛围）",
    moodAffinity: "neutral",
    fallbackGradient:
      "radial-gradient(circle at 60% 35%, rgba(245,158,11,0.28), transparent 55%), linear-gradient(160deg, #1E1B2E 0%, #0B1020 100%)"
  },
  {
    key: "ch05_campus_cafe",
    chapterId: "ch05_education_campus",
    url: "/assets/scenes/ch05_campus_cafe.webp",
    promptSummary: "雨夜伦敦街角暖灯咖啡馆靠窗卡座与笔记本电脑（轻松吐槽/赶稿高潮）",
    moodAffinity: "relief",
    fallbackGradient:
      "radial-gradient(circle at 35% 40%, rgba(245,158,11,0.3), transparent 55%), linear-gradient(160deg, #1F1D2C 0%, #0C1120 100%)"
  },
  {
    key: "ch06_cyber_lab",
    chapterId: "ch06_tech_innovation",
    url: "/assets/scenes/ch06_cyber_lab.webp",
    promptSummary: "雨夜深蓝地下 AI 观测实验室与琥珀全息投影（悬疑开场/调查线索）",
    moodAffinity: "clue",
    fallbackGradient:
      "radial-gradient(circle at 75% 25%, rgba(245,158,11,0.24), transparent 50%), linear-gradient(160deg, #111A2E 0%, #080C18 100%)"
  },
  {
    key: "ch06_cyber_lockdown",
    chapterId: "ch06_tech_innovation",
    url: "/assets/scenes/ch06_cyber_lockdown.svg",
    promptSummary: "封锁中的暗黑服务器走廊与琥珀警报光带（倒计时/密室解谜氛围）",
    moodAffinity: "tense",
    fallbackGradient:
      "radial-gradient(circle at 50% 60%, rgba(244,63,94,0.2), transparent 50%), linear-gradient(160deg, #16142A 0%, #0B0E1B 100%)"
  },
  {
    key: "ch02_cover",
    chapterId: "ch02_botany_flora",
    url: "/assets/scenes/ch02_cover.svg",
    promptSummary: "午夜玻璃植物温室穹顶与发光蕨类叶片（植物研究）",
    moodAffinity: "neutral",
    fallbackGradient: "linear-gradient(160deg, #132238 0%, #0B1020 100%)"
  },
  {
    key: "ch03_cover",
    chapterId: "ch03_wildlife_zoology",
    url: "/assets/scenes/ch03_cover.svg",
    promptSummary: "月光下的东非草原金合欢树剪影与远方篝火（动物保护）",
    moodAffinity: "neutral",
    fallbackGradient: "linear-gradient(160deg, #132238 0%, #0B1020 100%)"
  },
  {
    key: "ch04_cover",
    chapterId: "ch04_space_exploration",
    url: "/assets/scenes/ch04_cover.svg",
    promptSummary: "木卫二冰壳轨道深空哨站与巨大木星条纹（太空探索）",
    moodAffinity: "clue",
    fallbackGradient: "linear-gradient(160deg, #161838 0%, #0B1020 100%)"
  },
  {
    key: "ch07_cover",
    chapterId: "ch07_culture_history",
    url: "/assets/scenes/ch07_cover.svg",
    promptSummary: "闭馆后的伦敦大英博物馆穹顶展厅与暖光玻璃文物柜（文化历史）",
    moodAffinity: "clue",
    fallbackGradient: "linear-gradient(160deg, #1C192E 0%, #0B1020 100%)"
  },
  {
    key: "ch08_cover",
    chapterId: "ch08_language_evolution",
    url: "/assets/scenes/ch08_cover.svg",
    promptSummary: "古典密码破译室与发光象形石碑剪影（语言演化）",
    moodAffinity: "clue",
    fallbackGradient: "linear-gradient(160deg, #1A1633 0%, #0B1020 100%)"
  },
  {
    key: "ch09_cover",
    chapterId: "ch09_leisure_sports",
    url: "/assets/scenes/ch09_cover.svg",
    promptSummary: "夜场灯光球场看台与聚光灯束（娱乐运动）",
    moodAffinity: "neutral",
    fallbackGradient: "linear-gradient(160deg, #152236 0%, #0B1020 100%)"
  },
  {
    key: "ch10_cover",
    chapterId: "ch10_materials_objects",
    url: "/assets/scenes/ch10_cover.svg",
    promptSummary: "午夜工匠修复工作台与精密齿轮机械（物品材料）",
    moodAffinity: "neutral",
    fallbackGradient: "linear-gradient(160deg, #182032 0%, #0B1020 100%)"
  },
  {
    key: "ch11_cover",
    chapterId: "ch11_fashion_trends",
    url: "/assets/scenes/ch11_cover.svg",
    promptSummary: "午夜米兰秀场聚光灯 T 台与霓虹幕布（时尚潮流）",
    moodAffinity: "neutral",
    fallbackGradient: "linear-gradient(160deg, #1F1733 0%, #0B1020 100%)"
  },
  {
    key: "ch12_cover",
    chapterId: "ch12_diet_health",
    url: "/assets/scenes/ch12_cover.svg",
    promptSummary: "深夜温暖厨房料理台与冒着热气的玻璃器具（饮食健康）",
    moodAffinity: "relief",
    fallbackGradient: "linear-gradient(160deg, #142530 0%, #0B1020 100%)"
  },
  {
    key: "ch13_cover",
    chapterId: "ch13_architecture",
    url: "/assets/scenes/ch13_cover.svg",
    promptSummary: "夜色中的建筑设计蓝图桌与发光高塔剪影（建筑场所）",
    moodAffinity: "clue",
    fallbackGradient: "linear-gradient(160deg, #162038 0%, #0B1020 100%)"
  },
  {
    key: "ch14_cover",
    chapterId: "ch14_transport_travel",
    url: "/assets/scenes/ch14_cover.svg",
    promptSummary: "雨夜欧洲火车站台暖灯与夜行快车流光（交通旅行）",
    moodAffinity: "neutral",
    fallbackGradient: "linear-gradient(160deg, #122136 0%, #0B1020 100%)"
  },
  {
    key: "ch15_cover",
    chapterId: "ch15_government_policy",
    url: "/assets/scenes/ch15_cover.svg",
    promptSummary: "夜色中的古典议会市政厅穹顶与石柱（国家政府）",
    moodAffinity: "tense",
    fallbackGradient: "linear-gradient(160deg, #161B36 0%, #0B1020 100%)"
  },
  {
    key: "ch16_cover",
    chapterId: "ch16_society_economy",
    url: "/assets/scenes/ch16_cover.svg",
    promptSummary: "伦敦金融城雨夜摩天楼剪影与琥珀交易走势曲线（社会经济）",
    moodAffinity: "tense",
    fallbackGradient: "linear-gradient(160deg, #192136 0%, #0B1020 100%)"
  },
  {
    key: "ch17_cover",
    chapterId: "ch17_law_crime",
    url: "/assets/scenes/ch17_cover.svg",
    promptSummary: "午夜复古法庭木质天平与暖灯剪影（法律法规）",
    moodAffinity: "tense",
    fallbackGradient: "linear-gradient(160deg, #1F172A 0%, #0B1020 100%)"
  },
  {
    key: "ch18_cover",
    chapterId: "ch18_conflict_security",
    url: "/assets/scenes/ch18_cover.svg",
    promptSummary: "战略指挥室战术雷达圆盘与地形等高线（沙场争锋）",
    moodAffinity: "tense",
    fallbackGradient: "linear-gradient(160deg, #1D1528 0%, #0B1020 100%)"
  },
  {
    key: "ch19_cover",
    chapterId: "ch19_social_roles",
    url: "/assets/scenes/ch19_cover.svg",
    promptSummary: "夜色中温暖亮灯的英伦联排公寓窗户（社会角色）",
    moodAffinity: "neutral",
    fallbackGradient: "linear-gradient(160deg, #1B1932 0%, #0B1020 100%)"
  },
  {
    key: "ch20_cover",
    chapterId: "ch20_behavior_actions",
    url: "/assets/scenes/ch20_cover.svg",
    promptSummary: "行为心理观察镜室与交错光影路径（行为动作）",
    moodAffinity: "clue",
    fallbackGradient: "linear-gradient(160deg, #122434 0%, #0B1020 100%)"
  },
  {
    key: "ch21_cover",
    chapterId: "ch21_mind_wellness",
    url: "/assets/scenes/ch21_cover.svg",
    promptSummary: "宁静午夜疗愈诊室窗景与平缓心电波纹（身心健康）",
    moodAffinity: "relief",
    fallbackGradient: "linear-gradient(160deg, #122634 0%, #0B1020 100%)"
  },
  {
    key: "ch22_cover",
    chapterId: "ch22_time_logic",
    url: "/assets/scenes/ch22_cover.svg",
    promptSummary: "午夜古钟楼巨大发光表盘与星轨刻度（时间逻辑）",
    moodAffinity: "clue",
    fallbackGradient: "linear-gradient(160deg, #1B1736 0%, #0B1020 100%)"
  }
];

export interface AvatarProfile {
  key: string;
  initials: string;
  ringClass: string;
  bgClass: string;
}

export const AVATAR_PROFILES: Record<string, AvatarProfile> = {
  npc_elena: {
    key: "npc_elena",
    initials: "EL",
    ringClass: "border-emerald-400/50 text-emerald-200",
    bgClass: "bg-emerald-950/80"
  },
  npc_marcus: {
    key: "npc_marcus",
    initials: "MK",
    ringClass: "border-sky-400/50 text-sky-200",
    bgClass: "bg-sky-950/80"
  },
  npc_vera: {
    key: "npc_vera",
    initials: "VR",
    ringClass: "border-amber-400/60 text-amber-200",
    bgClass: "bg-amber-950/80"
  },
  npc_aria: {
    key: "npc_aria",
    initials: "AI",
    ringClass: "border-cyan-400/60 text-cyan-200",
    bgClass: "bg-cyan-950/80"
  },
  npc_toby: {
    key: "npc_toby",
    initials: "TB",
    ringClass: "border-orange-400/60 text-orange-200",
    bgClass: "bg-orange-950/80"
  },
  npc_prof: {
    key: "npc_prof",
    initials: "DR",
    ringClass: "border-violet-400/60 text-violet-200",
    bgClass: "bg-violet-950/80"
  }
};

export const assetResolver = new ManifestAssetResolver(SCENE_ASSETS);
