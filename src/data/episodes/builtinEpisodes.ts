import type { EpisodeScript } from "../../domain/story";

export const BUILTIN_EPISODES: EpisodeScript[] = [
  // ============================================================================
  // EPISODE 1: Ch.01 自然地理 — Polar Survival (极地求生)
  // ============================================================================
  {
    schemaVersion: "1.0",
    id: "ep_ch01_polar_survival",
    chapterId: "ch01_nature_geography",
    source: "builtin",
    genre: "survival",
    title: "白夜冰隙 · Polar Survival",
    subtitle: "Ch.01 自然地理 · 极地科考应急撤离",
    estimatedMinutes: 3,
    targetWordIds: [
      "w_deplete",
      "w_permafrost",
      "w_hazardous",
      "w_erode",
      "w_mitigate",
      "w_persevere",
      "w_barren",
      "w_altitude"
    ],
    reviewWordIds: [],
    initialFlags: { fuel: 35, teamMorale: 70 },
    entryNodeId: "n1_camp_opening",
    nodes: {
      n1_camp_opening: {
        id: "n1_camp_opening",
        type: "narration",
        beats: [
          {
            id: "b1",
            sceneKey: "ch01_polar_camp",
            mood: "neutral",
            speaker: { name: "旁白", role: "narrator" },
            text: {
              bilingualMixed:
                "北纬 78° 的午夜，绿松石般的极光在 {{v:w_barren|barren}} 的冰谷上空翻涌。帐篷里的煤油炉发出最后几声闷响。",
              englishFull:
                "At 78° North, emerald aurora ribbons ripple above a {{v:w_barren|barren}} glacial valley. Inside the tent, the kerosene heater sputters low.",
              zhTranslation:
                "北纬 78° 的午夜，绿松石般的极光在寸草不生的冰谷上空翻涌。帐篷里的煤油炉发出最后几声闷响。"
            }
          },
          {
            id: "b2",
            speaker: { name: "Elena · 冰川队长", role: "npc", avatarKey: "npc_elena" },
            mood: "clue",
            text: {
              bilingualMixed:
                "“坏消息：取暖燃料正在迅速 {{v:w_deplete|depleting}}。而且刚才的传感器显示，营地底下的 {{v:w_permafrost|permafrost}} 正在异常融化。”",
              englishFull:
                "\"Bad news: our heating fuel is rapidly {{v:w_deplete|depleting}}, and the sensors show the {{v:w_permafrost|permafrost}} beneath camp is thawing fast.\"",
              zhTranslation:
                "“坏消息：取暖燃料正在迅速耗尽，而且传感器显示营地底下的永久冻土层正在快速融化。”"
            }
          },
          {
            id: "b3",
            speaker: { name: "Marcus · 气象员", role: "npc", avatarKey: "npc_marcus" },
            mood: "tense",
            text: {
              bilingualMixed:
                "“暴风雪一小时后就会封山。如果我们不趁现在向更高 {{v:w_altitude|altitude}} 的 4 号中继站转移，明早就会被冻在冰谷里。”",
              englishFull:
                "\"A whiteout hits in an hour. Unless we climb to the higher {{v:w_altitude|altitude}} of Relay Station 4 now, we'll be trapped by dawn.\"",
              zhTranslation:
                "“暴风雪一小时后就会封山。除非我们现在爬上更高海拔的 4 号中继站，否则天亮前就会被困死。”"
            }
          }
        ],
        nextNodeId: "c1_chasm_synonym"
      },

      c1_chasm_synonym: {
        id: "c1_chasm_synonym",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch01_polar_chasm",
        mood: "tense",
        synonymTargetCue: "extremely dangerous / perilous",
        prompt: {
          bilingualMixed:
            "半小时后，暴风雪掀开了一道漆黑冰缝。对讲机里后方补给车还在全速驶来，你必须用最精准的雅思学术词向全队发出“极其危险”的红色预警：",
          englishFull:
            "Thirty minutes later, a howling blizzard exposes a hidden glacial crevasse. The supply sled is still approaching—radio the most precise IELTS warning for 'extremely dangerous':",
          zhTranslation:
            "半小时后暴风雪露出一道隐蔽冰缝，后方补给车仍在逼近——请选出最精准替代“extremely dangerous”的雅思词发出预警："
        },
        options: [
          {
            id: "opt_c1_hazardous",
            linkedWordId: "w_hazardous",
            label: {
              bilingualMixed: "广播：前方冰桥处于 {{v:w_hazardous|hazardous}} 状态，立即停驻！",
              englishFull: "Radio: \"The ice bridge is {{v:w_hazardous|hazardous}}—halt immediately!\""
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "精准命中！{{v:w_hazardous|hazardous}} 是雅思自然/安全场景最核心的“极其危险的”，完美同义替换 perilous / risky。补给车在冰缝前 3 米刹住了！",
              englishFull:
                "Spot-on! {{v:w_hazardous|hazardous}} directly paraphrases 'extremely dangerous / perilous' in IELTS passages. The supply sled brakes three meters short of the chasm!",
              zhTranslation:
                "精准命中！hazardous 直接同义替换 perilous / extremely dangerous，补给车在冰缝前及时刹住了！"
            },
            stateEffects: { teamMorale: 15 },
            nextNodeId: "n2_bridge_inspection"
          },
          {
            id: "opt_c1_barren",
            linkedWordId: "w_barren",
            label: {
              bilingualMixed: "广播：前方冰桥看起来很 {{v:w_barren|barren}}，注意减速。",
              englishFull: "Radio: \"The bridge ahead looks {{v:w_barren|barren}}—slow down.\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "语境偏差！{{v:w_barren|barren}} 指的是“贫瘠的、寸草不生的”（同 arid / desolate），不足以传达致命风险。补给车一时没反应过来，差点滑下冰坡！",
              englishFull:
                "Wrong nuance! {{v:w_barren|barren}} means lifeless or arid—not acutely dangerous. The sled nearly skids before Elena grabs the emergency flare!",
              zhTranslation:
                "语境偏差！barren 指“贫瘠荒凉”，不能传达致命危险。补给车差点打滑，幸好 Elena 紧急拉响信号弹！"
            },
            stateEffects: { teamMorale: -10 },
            nextNodeId: "n2_bridge_inspection"
          },
          {
            id: "opt_c1_altitude",
            linkedWordId: "w_altitude",
            label: {
              bilingualMixed: "广播：前方冰桥的 {{v:w_altitude|altitude}} 变化太大，小心！",
              englishFull: "Radio: \"Watch the sudden {{v:w_altitude|altitude}} on the bridge!\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "词义混淆！{{v:w_altitude|altitude}} 表示“海拔高度”（elevation），无法准确表达“极其危险”。队伍愣了半秒才猛踩刹车，虚惊一场。",
              englishFull:
                "Mismatch! {{v:w_altitude|altitude}} refers to elevation above sea level, not acute danger. The team hesitates a second before slamming the brakes.",
              zhTranslation:
                "词义混淆！altitude 是“海拔高度”，不表示危险。队员犹豫半秒才刹住车。"
            },
            stateEffects: { teamMorale: -5 },
            nextNodeId: "n2_bridge_inspection"
          }
        ]
      },

      n2_bridge_inspection: {
        id: "n2_bridge_inspection",
        type: "narration",
        beats: [
          {
            id: "b4",
            sceneKey: "ch01_polar_chasm",
            mood: "clue",
            speaker: { name: "Elena · 冰川队长", role: "npc", avatarKey: "npc_elena" },
            text: {
              bilingualMixed:
                "Elena 俯身用探灯照向桥墩：“融水和狂风正在从底部不断 {{v:w_erode|eroding}} 冰桥结构，但它仍是我们通往 4 号站的唯一近路。”",
              englishFull:
                "Elena sweeps her lantern along the arch: \"Meltwater and wind are steadily {{v:w_erode|eroding}} the ice bridge from below, yet it's our only shortcut to Station 4.\"",
              zhTranslation:
                "Elena 俯身用探灯照向桥墩：“融水和狂风正在从底部不断侵蚀冰桥结构，但它仍是通往 4 号站的唯一近路。”"
            }
          },
          {
            id: "b5",
            speaker: { name: "Marcus · 气象员", role: "npc", avatarKey: "npc_marcus" },
            mood: "tense",
            text: {
              bilingualMixed:
                "“我们手里还有碳纤维雪板和绳索——如果我们先铺设承重轨、分散重量，就能大大降低塌陷风险！”",
              englishFull:
                "\"We still have carbon sled rails and anchor lines—if we spread our load across the arch, we can significantly lessen the risk of collapse!\"",
              zhTranslation:
                "“我们还有碳纤维雪板和绳索——先铺承重轨分散重量，就能大幅减轻塌陷风险！”"
            }
          }
        ],
        nextNodeId: "c2_mitigate_decision"
      },

      c2_mitigate_decision: {
        id: "c2_mitigate_decision",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch01_polar_chasm",
        mood: "tense",
        synonymTargetCue: "alleviate / lessen the risk",
        prompt: {
          bilingualMixed:
            "现在由你拍板过桥战术！选出最贴合“减轻风险（lessen the risk）”的雅思高分动词下达指令：",
          englishFull:
            "It's your call as expedition lead. Pick the sharpest IELTS verb for 'lessen / alleviate the risk' to issue the crossing plan:",
          zhTranslation:
            "现在由你拍板过桥战术！选出最贴合“减轻风险”的雅思动词下达指令："
        },
        options: [
          {
            id: "opt_c2_mitigate",
            linkedWordId: "w_mitigate",
            label: {
              bilingualMixed: "铺设碳板锚点，先 {{v:w_mitigate|mitigate}} 塌陷风险再逐一通过",
              englishFull: "Lay carbon rails to {{v:w_mitigate|mitigate}} the collapse risk first"
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "7.5 分神词！{{v:w_mitigate|mitigate}} 是雅思写作和阅读中“缓解危害/减轻风险”的王牌表达（同 alleviate / reduce the impact of）。全队稳步踏过冰缝！",
              englishFull:
                "Band 7.5 precision! {{v:w_mitigate|mitigate}} is an IELTS staple for lessening harm or risk (synonym: alleviate). The entire team crosses safely!",
              zhTranslation:
                "7.5 分精准用词！mitigate 是雅思中“减轻风险/缓解影响”的核心词，全队安全跨过冰缝！"
            },
            stateEffects: { teamMorale: 15 },
            nextNodeId: "c3_final_push"
          },
          {
            id: "opt_c2_erode",
            linkedWordId: "w_erode",
            label: {
              bilingualMixed: "用冰镐敲掉表层，先 {{v:w_erode|erode}} 冰桥边缘再通过",
              englishFull: "Chip the rim to {{v:w_erode|erode}} the bridge before crossing"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "危险操作！{{v:w_erode|erode}} 是“侵蚀、削弱”（wear away），敲击反而加速了冰桥脆弱。好在安全绳把大家拉住了！",
              englishFull:
                "Risky move! {{v:w_erode|erode}} means to wear away or weaken—chipping made the bridge thinner, though the safety rope held everyone!",
              zhTranslation:
                "危险操作！erode 是“侵蚀/削弱”，这么做反而削弱了冰桥，幸好安全绳拉住了大家！"
            },
            stateEffects: { teamMorale: -10 },
            nextNodeId: "c3_final_push"
          },
          {
            id: "opt_c2_deplete",
            linkedWordId: "w_deplete",
            label: {
              bilingualMixed: "立刻开启全功率照明，{{v:w_deplete|deplete}} 备用电池来照路",
              englishFull: "Blast every floodlight and {{v:w_deplete|deplete}} spare batteries now"
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "勉强过关，但代价不小！{{v:w_deplete|deplete}} 是“耗尽、消耗殆尽”（exhaust / drain）。虽然看清了路，但备用电量见底了。",
              englishFull:
                "You made it across, at a cost—{{v:w_deplete|deplete}} means to exhaust or drain a reserve. You saw the path, but spare power is nearly gone.",
              zhTranslation:
                "勉强通过，但代价不小！deplete 意为“耗尽”，虽然看清了路，但备用电量快见底了。"
            },
            stateEffects: { fuel: -15 },
            nextNodeId: "c3_final_push"
          }
        ]
      },

      c3_final_push: {
        id: "c3_final_push",
        type: "choice",
        challengeKind: "context_cloze",
        sceneKey: "ch01_polar_camp",
        mood: "clue",
        synonymTargetCue: "persist / keep going through adversity",
        prompt: {
          bilingualMixed:
            "距离 4 号中继站只剩最后 400 米逆风陡坡，队员体能接近极限。请用一句最提气的雅思高分词鼓励大家“在逆境中咬牙坚持”：",
          englishFull:
            "Only 400 meters of headwind remain to Station 4, and exhaustion is setting in. Rally the crew with the right IELTS verb for 'persist through hardship':",
          zhTranslation:
            "距中继站仅剩 400 米逆风陡坡，队员接近极限。选出最贴合“在逆境中坚持”的动词鼓励全队："
        },
        options: [
          {
            id: "opt_c3_persevere",
            linkedWordId: "w_persevere",
            label: {
              bilingualMixed: "“灯光就在前面——只要我们 {{v:w_persevere|persevere}}，十分钟后就能喝上热茶！”",
              englishFull: "\"The beacon is right ahead—if we {{v:w_persevere|persevere}}, we'll reach warmth in ten minutes!\""
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "完美收官！{{v:w_persevere|persevere}}（锲而不舍地坚持，同 persist / endure）点燃了全队斗志，你们成功推开了 4 号中继站的保温舱门！",
              englishFull:
                "Brilliant finish! {{v:w_persevere|persevere}} (persist / endure) rallies the squad, and you push open the heated airlock of Relay Station 4!",
              zhTranslation:
                "完美收官！persevere 意为“在逆境中坚持”，点燃了全队斗志，你们成功抵达 4 号中继站！"
            },
            nextNodeId: "end_polar_victory"
          },
          {
            id: "opt_c3_deplete2",
            linkedWordId: "w_deplete",
            label: {
              bilingualMixed: "“咬紧牙关，继续 {{v:w_deplete|deplete}} 这段陡坡吧！”",
              englishFull: "\"Stay strong and {{v:w_deplete|deplete}} this final ridge!\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "词义不对哦～{{v:w_deplete|deplete}} 是“耗尽资源”，不能接“坚持爬坡”。Marcus 忍不住笑了一声，反而让大家松了口气，互相搀扶着爬上了中继站。",
              englishFull:
                "Not quite—{{v:w_deplete|deplete}} means to drain resources, not push through hardship. Marcus chuckles at the slip, lightening the mood as you haul each other into Station 4.",
              zhTranslation:
                "词义不对哦，deplete 是“耗尽”，不是“坚持”。好在 Marcus 被逗笑，气氛缓和，大家互相搀扶进了中继站。"
            },
            nextNodeId: "end_polar_victory"
          },
          {
            id: "opt_c3_permafrost",
            linkedWordId: "w_permafrost",
            label: {
              bilingualMixed: "“保持队形，我们在 {{v:w_permafrost|permafrost}} 上稳步前行！”",
              englishFull: "\"Hold formation across the {{v:w_permafrost|permafrost}}!\""
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "语法通顺且记住了 {{v:w_permafrost|permafrost}}（永久冻土），不过本题最贴合“坚持（persist）”的还是 {{v:w_persevere|persevere}}。全队最终顺利进站！",
              englishFull:
                "Grammatically solid use of {{v:w_permafrost|permafrost}}, though {{v:w_persevere|persevere}} best matches 'persist'. Either way, everyone reaches Station 4 safely!",
              zhTranslation:
                "用法自然且巩固了永久冻土 permafrost，不过最贴合“坚持”的是 persevere。全队顺利进站！"
            },
            nextNodeId: "end_polar_victory"
          }
        ]
      },

      end_polar_victory: {
        id: "end_polar_victory",
        type: "ending",
        endingTitle: "极光归航 · Station 4 Reached",
        endingRank: "S",
        sceneKey: "ch01_polar_camp",
        mood: "relief",
        epilogue: {
          bilingualMixed:
            "暖气与琥珀色灯光包裹了整间科考站。你在暴风雪中不仅救下了全队，还顺手攻克了自然地理高频词群——{{v:w_deplete|deplete}}、{{v:w_hazardous|hazardous}}、{{v:w_mitigate|mitigate}} 与 {{v:w_persevere|persevere}} 已全部收入你的真经词囊。",
          englishFull:
            "Warmth and amber light flood the research outpost. Through the Arctic night, you guided the crew home—locking in {{v:w_deplete|deplete}}, {{v:w_hazardous|hazardous}}, {{v:w_mitigate|mitigate}}, and {{v:w_persevere|persevere}} along the way.",
          zhTranslation:
            "暖气与琥珀色灯光包裹了整间科考站。你在暴风雪中带全队安全归来，并牢牢掌握了这组自然地理核心雅思词汇。"
        }
      }
    }
  },

  // ============================================================================
  // EPISODE 2: Ch.06 科技发明 — Midnight Vault (密室算法疑云)
  // ============================================================================
  {
    schemaVersion: "1.0",
    id: "ep_ch06_cyber_mystery",
    chapterId: "ch06_tech_innovation",
    source: "builtin",
    genre: "mystery",
    title: "零点密室协议 · Midnight Vault",
    subtitle: "Ch.06 科技发明 · 地下实验室安全疑案",
    estimatedMinutes: 3,
    targetWordIds: [
      "w_breach",
      "w_obsolete",
      "w_authentic",
      "w_flaw",
      "w_encrypt",
      "w_simulate",
      "w_disrupt",
      "w_detect"
    ],
    reviewWordIds: [],
    initialFlags: { lockdownSeconds: 180 },
    entryNodeId: "m1_lab_intro",
    nodes: {
      m1_lab_intro: {
        id: "m1_lab_intro",
        type: "narration",
        beats: [
          {
            id: "mb1",
            sceneKey: "ch06_cyber_lab",
            mood: "clue",
            speaker: { name: "旁白", role: "narrator" },
            text: {
              bilingualMixed:
                "雨点敲打着地下观测室的落地窗。午夜 00:07，主控台突然响起低鸣——有人触发了最高级别的数据安全警报。",
              englishFull:
                "Rain streaks the tall windows of the underground observatory. At 00:07, a low chime echoes—someone just tripped the top-tier security alarm.",
              zhTranslation:
                "雨点敲打着地下观测室的落地窗。午夜 00:07，主控台响起低鸣——有人触发了最高级安全警报。"
            }
          },
          {
            id: "mb2",
            speaker: { name: "Vera · 首席安全官", role: "npc", avatarKey: "npc_vera" },
            mood: "tense",
            text: {
              bilingualMixed:
                "“系统刚刚 {{v:w_detect|detected}} 到一笔异常登录，核心模型权重疑似发生 {{v:w_breach|breach}}！走廊气密门已经自动锁死了。”",
              englishFull:
                "\"Our sensors just {{v:w_detect|detected}} an anomalous login—we may have a core model {{v:w_breach|breach}}! The vault doors have sealed automatically.\"",
              zhTranslation:
                "“系统刚刚侦测到异常登录，核心模型可能发生了安全泄露！走廊气密门已自动锁死。”"
            }
          },
          {
            id: "mb3",
            speaker: { name: "ARIA · 守夜 AI", role: "npc", avatarKey: "npc_aria" },
            mood: "clue",
            text: {
              bilingualMixed:
                "“警告：该入侵者试图 {{v:w_disrupt|disrupt}} 电源调度，并下载昨晚已经 {{v:w_encrypt|encrypted}} 的核心档案。请安全架构师在 3 分钟内锁定漏洞。”",
              englishFull:
                "\"Alert: the intruder is attempting to {{v:w_disrupt|disrupt}} power routing and exfiltrate files {{v:w_encrypt|encrypted}} last night. Isolate the entry point within three minutes.\"",
              zhTranslation:
                "“警告：入侵者正试图扰乱供电并窃取昨晚加密的核心档案。请在 3 分钟内锁定漏洞。”"
            }
          }
        ],
        nextNodeId: "mc1_flaw_hunt"
      },

      mc1_flaw_hunt: {
        id: "mc1_flaw_hunt",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch06_cyber_lockdown",
        mood: "tense",
        synonymTargetCue: "outdated / no longer supported",
        prompt: {
          bilingualMixed:
            "你冲进服务器走廊调出日志，发现攻击源居然来自一台 2019 年遗留的旧验证网关——它早就被新协议淘汰了。向 Vera 汇报时，选出最精准的“过时淘汰”学术词：",
          englishFull:
            "In the sealed server corridor, logs trace the attack to a 2019 legacy gateway long replaced by newer protocols. Report to Vera using the sharpest IELTS adjective for 'outdated':",
          zhTranslation:
            "日志显示攻击源来自一台早被淘汰的 2019 旧网关。向 Vera 汇报时，选出最精准表达“过时/被淘汰”的词："
        },
        options: [
          {
            id: "opt_m1_obsolete",
            linkedWordId: "w_obsolete",
            label: {
              bilingualMixed: "“入侵点是一台早已 {{v:w_obsolete|obsolete}} 的旧网关，立刻切断它！”",
              englishFull: "\"They slipped in through an {{v:w_obsolete|obsolete}} gateway—cut its line now!\""
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "干脆利落！{{v:w_obsolete|obsolete}}（过时的、被新技术取代的，同 outdated / superseded）是雅思科技类超高频词。旧网关被瞬间隔离！",
              englishFull:
                "Razor-sharp! {{v:w_obsolete|obsolete}} (outdated / superseded) is a quintessential IELTS tech word. The legacy gateway is isolated instantly!",
              zhTranslation:
                "干脆利落！obsolete 意为“过时被淘汰的”，旧网关瞬间被物理隔离！"
            },
            nextNodeId: "m2_signature_clue"
          },
          {
            id: "opt_m1_authentic",
            linkedWordId: "w_authentic",
            label: {
              bilingualMixed: "“入侵点是一台 {{v:w_authentic|authentic}} 网关，立刻切断它！”",
              englishFull: "\"They came through an {{v:w_authentic|authentic}} gateway—cut it!\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "说反啦！{{v:w_authentic|authentic}} 是“真实合法的”（genuine），Vera 差点误把主生产网关给断掉了，幸好 ARIA 拦了一手！",
              englishFull:
                "Opposite meaning! {{v:w_authentic|authentic}} means genuine or legitimate—Vera nearly severed the live production line before ARIA intervened!",
              zhTranslation:
                "说反了！authentic 意为“真实合法的”，Vera 差点错切主网关，幸好 AI 拦住了！"
            },
            nextNodeId: "m2_signature_clue"
          },
          {
            id: "opt_m1_simulate",
            linkedWordId: "w_simulate",
            label: {
              bilingualMixed: "“入侵点是一台 {{v:w_simulate|simulated}} 网关，先观察一下。”",
              englishFull: "\"It's a {{v:w_simulate|simulated}} gateway—let's watch it.\""
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "思路挺机敏，{{v:w_simulate|simulate}} 意为“模拟/仿真”（replicate / model），但此处的旧设备属于真实遗留硬件，最精准的词是 {{v:w_obsolete|obsolete}}。",
              englishFull:
                "Clever hypothesis—{{v:w_simulate|simulate}} means to imitate or model—though this box is real outdated hardware, so {{v:w_obsolete|obsolete}} fits best.",
              zhTranslation:
                "simulate 是“模拟/仿真”，而这台设备属于真实老旧硬件，最精准的词是 obsolete。"
            },
            nextNodeId: "m2_signature_clue"
          }
        ]
      },

      m2_signature_clue: {
        id: "m2_signature_clue",
        type: "narration",
        beats: [
          {
            id: "mb4",
            sceneKey: "ch06_cyber_lockdown",
            mood: "clue",
            speaker: { name: "Vera · 首席安全官", role: "npc", avatarKey: "npc_vera" },
            text: {
              bilingualMixed:
                "Vera 盯着日志皱眉：“等等……这个操作手法太工整了，像是在刻意暴露一处逻辑 {{v:w_flaw|flaw}}，而不是为了偷数据。”",
              englishFull:
                "Vera narrows her eyes at the trace: \"Wait... this pattern is too surgical. Someone is spotlighting a hidden logic {{v:w_flaw|flaw}} rather than stealing files.\"",
              zhTranslation:
                "Vera 皱眉看着日志：“等等……手法太工整了，像在故意暴露一处逻辑缺陷，而不是偷数据。”"
            }
          },
          {
            id: "mb5",
            speaker: { name: "ARIA · 守夜 AI", role: "npc", avatarKey: "npc_aria" },
            mood: "clue",
            text: {
              bilingualMixed:
                "“检测到一段加密签名，署名是实验室红队总工。请问是否核验该签名是否为‘真实无伪造’？”",
              englishFull:
                "\"Signed token recovered from the Red Team lead. Shall I verify whether this credential is genuine rather than forged?\"",
              zhTranslation:
                "“检测到来自红队总工的加密签名，是否核验其真实合法性？”"
            }
          }
        ],
        nextNodeId: "mc2_authentic_check"
      },

      mc2_authentic_check: {
        id: "mc2_authentic_check",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch06_cyber_lab",
        mood: "clue",
        synonymTargetCue: "genuine / verifiable (not forged)",
        prompt: {
          bilingualMixed:
            "关键反转就在眼前！请选出与“真实可验证（genuine）”完全对应的雅思高频词，向 ARIA 下达核验指令：",
          englishFull:
            "The plot twist hangs on this check. Issue the command to ARIA using the IELTS synonym for 'genuine / legitimate':",
          zhTranslation:
            "真相就在眼前！选出对应“genuine（真实可信）”的雅思高频词向 ARIA 下达指令："
        },
        options: [
          {
            id: "opt_m2_authentic",
            linkedWordId: "w_authentic",
            label: {
              bilingualMixed: "核验该红队签名是否 {{v:w_authentic|authentic}}",
              englishFull: "Verify whether the Red Team signature is {{v:w_authentic|authentic}}"
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "真相大白！{{v:w_authentic|authentic}}（真实的、非伪造的，同 genuine / verifiable）核验通过——原来这是红队临时发起的零点渗透演练，用来提前测试密室防线！",
              englishFull:
                "Mystery cracked! {{v:w_authentic|authentic}} (genuine / verifiable) checks out green—it was an unannounced Red Team drill testing your midnight defenses!",
              zhTranslation:
                "真相大白！authentic 核验通过——原来这是红队发起的午夜压力演练！"
            },
            nextNodeId: "mc3_simulate_wrap"
          },
          {
            id: "opt_m2_flaw",
            linkedWordId: "w_flaw",
            label: {
              bilingualMixed: "核验该红队签名是否 {{v:w_flaw|flaw}}",
              englishFull: "Verify whether the signature is {{v:w_flaw|flaw}}"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "词性和词义都错啦！{{v:w_flaw|flaw}} 是名词“缺陷/漏洞”（defect），这里需要形容词“真实的” {{v:w_authentic|authentic}}。ARIA 自动帮你补全了指令，确认了红队身份。",
              englishFull:
                "Both meaning and part of speech missed! {{v:w_flaw|flaw}} is a noun ('defect'), whereas you needed the adjective {{v:w_authentic|authentic}}. ARIA auto-corrects and confirms the Red Team drill.",
              zhTranslation:
                "flaw 是名词“漏洞/缺陷”，这里需要形容词 authentic（真实的）。ARIA 自动纠偏后确认了红队身份。"
            },
            nextNodeId: "mc3_simulate_wrap"
          },
          {
            id: "opt_m2_disrupt",
            linkedWordId: "w_disrupt",
            label: {
              bilingualMixed: "直接 {{v:w_disrupt|disrupt}} 这条签名通道",
              englishFull: "Immediately {{v:w_disrupt|disrupt}} the signature channel"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "误伤友军！{{v:w_disrupt|disrupt}} 是“扰乱/中断”（interrupt），你把红队的解除警报信号一起切掉了，大家多在密室里吹了五分钟冷风。",
              englishFull:
                "Friendly fire! {{v:w_disrupt|disrupt}} means to interrupt—you blocked the Red Team's all-clear signal, adding five chilly minutes to the lockdown.",
              zhTranslation:
                "误伤友军！disrupt 是“扰乱中断”，你顺手把解除警报的信号也切掉了。"
            },
            nextNodeId: "mc3_simulate_wrap"
          }
        ]
      },

      mc3_simulate_wrap: {
        id: "mc3_simulate_wrap",
        type: "choice",
        challengeKind: "context_cloze",
        sceneKey: "ch06_cyber_lab",
        mood: "relief",
        synonymTargetCue: "recreate artificially to test (replicate / model)",
        prompt: {
          bilingualMixed:
            "气密门缓缓开启，红队总工发来致歉咖啡券。你在事故复盘报告中写下结语：“本次夜间警报其实是一次预先设计的____攻击演练。”选出最地道的动词：",
          englishFull:
            "The airlock unseals with a coffee voucher from the Red Team. Finish your incident log: 'Tonight's alert was a controlled exercise designed to ____ a real intrusion.'",
          zhTranslation:
            "警报解除，你在复盘报告里补全结语：“本次演练旨在____真实入侵。”选出最地道的动词："
        },
        options: [
          {
            id: "opt_m3_simulate",
            linkedWordId: "w_simulate",
            label: {
              bilingualMixed: "填入 {{v:w_simulate|simulate}}（仿真模拟演练）",
              englishFull: "Log: designed to {{v:w_simulate|simulate}} a real intrusion"
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "完美收尾！{{v:w_simulate|simulate}}（模拟、仿真，同 replicate / model）正是科技文献中“模拟实验/演练”的标准用词。",
              englishFull:
                "Clean wrap-up! {{v:w_simulate|simulate}} (model / replicate) is the exact academic verb for running test scenarios.",
              zhTranslation:
                "完美收尾！simulate 正是科技场景里“模拟演练”的标准动词。"
            },
            nextNodeId: "end_cyber_solved"
          },
          {
            id: "opt_m3_encrypt",
            linkedWordId: "w_encrypt",
            label: {
              bilingualMixed: "填入 {{v:w_encrypt|encrypt}}（加密演练）",
              englishFull: "Log: designed to {{v:w_encrypt|encrypt}} a real intrusion"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "搭配不对～{{v:w_encrypt|encrypt}} 是“给数据加密”（encode），不能用来“加密一次入侵”；模拟演练应该用 {{v:w_simulate|simulate}}。",
              englishFull:
                "Wrong collocation—you {{v:w_encrypt|encrypt}} data, not an intrusion! {{v:w_simulate|simulate}} is the verb you wanted.",
              zhTranslation:
                "搭配不对，encrypt 是“加密数据”，不能修饰“入侵演练”，应该用 simulate。"
            },
            nextNodeId: "end_cyber_solved"
          },
          {
            id: "opt_m3_detect",
            linkedWordId: "w_detect",
            label: {
              bilingualMixed: "填入 {{v:w_detect|detect}}（侦测入侵）",
              englishFull: "Log: designed to {{v:w_detect|detect}} a real intrusion"
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "语义也说得通（演练是为了提升侦测能力），巩固了 {{v:w_detect|detect}}（spot / identify）；如果强调“人工仿真演练”，{{v:w_simulate|simulate}} 更贴合原提示。",
              englishFull:
                "Reasonable phrasing—{{v:w_detect|detect}} means to spot or identify—though {{v:w_simulate|simulate}} precisely matches 'recreate artificially'.",
              zhTranslation:
                "语义通顺且巩固了 detect（侦测），但对应“仿真模拟”的最优词是 simulate。"
            },
            nextNodeId: "end_cyber_solved"
          }
        ]
      },

      end_cyber_solved: {
        id: "end_cyber_solved",
        type: "ending",
        endingTitle: "密室归零 · Protocol Secured",
        endingRank: "S",
        sceneKey: "ch06_cyber_lab",
        mood: "relief",
        epilogue: {
          bilingualMixed:
            "雨势渐歇，红队把漏洞报告标为了绿灯。你不仅守住了午夜实验室，还顺手收割了科技高频词——{{v:w_breach|breach}}、{{v:w_obsolete|obsolete}}、{{v:w_authentic|authentic}} 与 {{v:w_simulate|simulate}}。",
          englishFull:
            "The rain eases as the Red Team marks the vault green. You safeguarded the lab and captured core IELTS tech terms—{{v:w_breach|breach}}, {{v:w_obsolete|obsolete}}, {{v:w_authentic|authentic}}, and {{v:w_simulate|simulate}}.",
          zhTranslation:
            "雨势渐歇，密室恢复绿灯。你顺利通过了午夜演练，并收割了整组科技发明高频雅思词。"
        }
      }
    }
  },

  // ============================================================================
  // EPISODE 3: Ch.05 学校教育 — 3 AM Dissertation Rescue (伦敦留学惊魂夜)
  // ============================================================================
  {
    schemaVersion: "1.0",
    id: "ep_ch05_campus_sitcom",
    chapterId: "ch05_education_campus",
    source: "builtin",
    genre: "sitcom",
    title: "凌晨三点的伦敦论文保卫战",
    subtitle: "Ch.05 学校教育 · 3 AM Dissertation Rescue",
    estimatedMinutes: 3,
    targetWordIds: [
      "w_procrastinate",
      "w_plagiarize",
      "w_scrutinize",
      "w_coherent",
      "w_cite",
      "w_compulsory",
      "w_curriculum",
      "w_empirical"
    ],
    reviewWordIds: [],
    initialFlags: { caffeine: 80, gradeRisk: 40 },
    entryNodeId: "s1_library_panic",
    nodes: {
      s1_library_panic: {
        id: "s1_library_panic",
        type: "narration",
        beats: [
          {
            id: "sb1",
            sceneKey: "ch05_campus_library",
            mood: "neutral",
            speaker: { name: "旁白", role: "narrator" },
            text: {
              bilingualMixed:
                "伦敦大学古老的图书馆里只剩三盏绿罩台灯亮着。明天早九点，这门 {{v:w_compulsory|compulsory}} 研讨课的小论文就要截止提交。",
              englishFull:
                "Only three green banker's lamps glow in the midnight London library. Tomorrow at 9 AM, the essay for your {{v:w_compulsory|compulsory}} seminar is due.",
              zhTranslation:
                "伦敦大学图书馆里只剩三盏绿罩台灯。明早九点，这门必修研讨课的论文就要截止。"
            }
          },
          {
            id: "sb2",
            speaker: { name: "Toby · 英国室友", role: "npc", avatarKey: "npc_toby" },
            mood: "clue",
            text: {
              bilingualMixed:
                "Toby 捧着两杯美式晃过来：“老实交代，整个 {{v:w_curriculum|curriculum}} 里就数你最会 {{v:w_procrastinate|procrastinate}}——现在正文写到哪一段了？”",
              englishFull:
                "Toby glides over with two Americanos: \"Be honest—nobody across the entire {{v:w_curriculum|curriculum}} can {{v:w_procrastinate|procrastinate}} like you. Which paragraph are you even on?\"",
              zhTranslation:
                "Toby 端着两杯美式走过来：“老实说，整个专业课程里就数你最会拖延——现在写到哪一段了？”"
            }
          },
          {
            id: "sb3",
            speaker: { name: "Dr. Patel · 导师邮件弹窗", role: "npc", avatarKey: "npc_prof" },
            mood: "tense",
            text: {
              bilingualMixed:
                "电脑右下角突然弹出导师群发提醒：“我将逐字 {{v:w_scrutinize|scrutinize}} 所有引用来源，任何未标明出处直接复制的行为都会被判学术违纪。”",
              englishFull:
                "A midnight email pops up from Dr. Patel: \"I will {{v:w_scrutinize|scrutinize}} every reference closely—copying uncredited text will trigger academic misconduct.\"",
              zhTranslation:
                "导师邮件弹窗：“我将严密审查每条引用，未经标注直接照搬都会被判学术违纪。”"
            }
          }
        ],
        nextNodeId: "sc1_plagiarize_trap"
      },

      sc1_plagiarize_trap: {
        id: "sc1_plagiarize_trap",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch05_campus_library",
        mood: "tense",
        synonymTargetCue: "formally reference / quote a study",
        prompt: {
          bilingualMixed:
            "Toby 扫了一眼你的草稿吓了一跳：“你第 3 段直接贴了维基百科原话，这会被查重系统判成 {{v:w_plagiarize|plagiarizing}}（剽窃）！”你必须立刻改写并规范“引用文献”，选出正确动词：",
          englishFull:
            "Toby gasps at your draft: \"Paragraph 3 lifts a paragraph straight from a blog—that's {{v:w_plagiarize|plagiarizing}}!\" Fix it fast by choosing the IELTS verb for 'formally reference a source':",
          zhTranslation:
            "Toby 提醒你第 3 段照搬原文会被判剽窃，需要立刻改写并规范“引用文献”，选出正确动词："
        },
        options: [
          {
            id: "opt_s1_cite",
            linkedWordId: "w_cite",
            label: {
              bilingualMixed: "用自己的话转述，并规范 {{v:w_cite|cite}} 原始期刊论文",
              englishFull: "Paraphrase cleanly and {{v:w_cite|cite}} the original journal"
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "教科书级自救！{{v:w_cite|cite}}（引用、援引，同 reference / quote）是雅思学术写作必备词。查重率瞬间从 42% 跌回 6%！",
              englishFull:
                "Textbook rescue! {{v:w_cite|cite}} (reference / quote) is essential in academic English. Your similarity score drops from 42% down to 6%!",
              zhTranslation:
                "教科书级自救！cite 意为“引用文献”，查重率瞬间降到安全线！"
            },
            nextNodeId: "s2_cafe_rewrite"
          },
          {
            id: "opt_s1_plagiarize",
            linkedWordId: "w_plagiarize",
            label: {
              bilingualMixed: "换几本冷门书继续 {{v:w_plagiarize|plagiarize}} 几句",
              englishFull: "Quietly {{v:w_plagiarize|plagiarize}} an obscure textbook instead"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "Toby 一把抢走了你的键盘！{{v:w_plagiarize|plagiarize}} 就是“抄袭/剽窃”（copy without credit），在英国高校可是大忌，赶紧改成规范 {{v:w_cite|cite}}！",
              englishFull:
                "Toby snatches your keyboard! {{v:w_plagiarize|plagiarize}} literally means stealing uncredited text—a huge academic taboo. You switch to proper citations!",
              zhTranslation:
                "Toby 一把按住你的手！plagiarize 就是“抄袭剽窃”，赶紧改成规范引用 cite！"
            },
            nextNodeId: "s2_cafe_rewrite"
          },
          {
            id: "opt_s1_procrastinate",
            linkedWordId: "w_procrastinate",
            label: {
              bilingualMixed: "先刷十分钟短视频 {{v:w_procrastinate|procrastinate}} 一下再改",
              englishFull: "Watch ten minutes of reels to {{v:w_procrastinate|procrastinate}}"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "都凌晨三点了还 {{v:w_procrastinate|procrastinate}}（拖延，put off）！Toby 强行收走了你的手机，拖着你转战街角通宵咖啡馆。",
              englishFull:
                "Still {{v:w_procrastinate|procrastinating}} at 3 AM! Toby confiscates your phone and drags you to the 24-hour corner café.",
              zhTranslation:
                "凌晨三点还在拖延（procrastinate）！Toby 没收了你的手机，拖着你去通宵咖啡馆赶稿。"
            },
            nextNodeId: "s2_cafe_rewrite"
          }
        ]
      },

      s2_cafe_rewrite: {
        id: "s2_cafe_rewrite",
        type: "narration",
        beats: [
          {
            id: "sb4",
            sceneKey: "ch05_campus_cafe",
            mood: "relief",
            speaker: { name: "旁白", role: "narrator" },
            text: {
              bilingualMixed:
                "图书馆闭馆清场，你们躲进街角 24 小时暖灯咖啡馆。雨滴在玻璃上反着微光，距离交稿只剩 4 小时。",
              englishFull:
                "With the library closing, you relocate to a warm 24-hour corner café. Raindrops sparkle on the window with four hours left on the clock.",
              zhTranslation:
                "图书馆清场后，你们转战街角 24 小时暖灯咖啡馆，距交稿仅剩 4 小时。"
            }
          },
          {
            id: "sb5",
            speaker: { name: "Toby · 英国室友", role: "npc", avatarKey: "npc_toby" },
            mood: "clue",
            text: {
              bilingualMixed:
                "“读完你结论段了——观点挺犀利，但你光喊口号没放实验调查数据。Dr. Patel 最看重‘有实验观察支撑的（evidence-based）’证据！”",
              englishFull:
                "\"Read your conclusion—bold claim, zero survey numbers. Dr. Patel is obsessed with 'evidence-based, experimental' proof!\"",
              zhTranslation:
                "“结论段观点不错，但光讲道理没数据。导师最看重基于实验观察的实证证据！”"
            }
          }
        ],
        nextNodeId: "sc2_empirical_boost"
      },

      sc2_empirical_boost: {
        id: "sc2_empirical_boost",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch05_campus_cafe",
        mood: "clue",
        synonymTargetCue: "evidence-based / experimental",
        prompt: {
          bilingualMixed:
            "把你上周做的 200 份问卷数据加进正文，并用最地道的高分形容词升级标题——选出对应“evidence-based（实证的）”的词：",
          englishFull:
            "Drop your 200-student survey results into Section 4 and upgrade the heading with the Band 7.5 adjective for 'evidence-based / experimental':",
          zhTranslation:
            "把问卷数据补进正文，选出最精准对应“evidence-based（实证的）”的雅思形容词："
        },
        options: [
          {
            id: "opt_s2_empirical",
            linkedWordId: "w_empirical",
            label: {
              bilingualMixed: "补入 {{v:w_empirical|empirical}} 数据表格支撑核心论点",
              englishFull: "Insert {{v:w_empirical|empirical}} survey tables to back the claim"
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "高分暴击！{{v:w_empirical|empirical}}（实证的、基于观察实验的，同 evidence-based / observational）一放进小标题，论文瞬间有了顶级期刊气质！",
              englishFull:
                "Band 7.5 upgrade! Adding {{v:w_empirical|empirical}} (evidence-based / observational) gives your essay instant academic weight!",
              zhTranslation:
                "高分暴击！empirical 意为“实证的/基于实验数据的”，论文学术质感瞬间拉满！"
            },
            nextNodeId: "sc3_coherent_polish"
          },
          {
            id: "opt_s2_compulsory",
            linkedWordId: "w_compulsory",
            label: {
              bilingualMixed: "补入 {{v:w_compulsory|compulsory}} 数据表格支撑论点",
              englishFull: "Insert {{v:w_compulsory|compulsory}} survey tables"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "意思串台啦！{{v:w_compulsory|compulsory}} 是“强制的、必修的”（mandatory），不能形容“实证数据”。Toby 笑着帮你改成了 {{v:w_empirical|empirical}}。",
              englishFull:
                "Wrong match! {{v:w_compulsory|compulsory}} means mandatory, not evidence-based. Toby laughs and swaps it to {{v:w_empirical|empirical}}.",
              zhTranslation:
                "compulsory 是“必修/强制的”，不是“实证的”。Toby 笑着帮你改回了 empirical。"
            },
            nextNodeId: "sc3_coherent_polish"
          },
          {
            id: "opt_s2_curriculum",
            linkedWordId: "w_curriculum",
            label: {
              bilingualMixed: "在段落里顺便展开聊一下 {{v:w_curriculum|curriculum}} 改革",
              englishFull: "Add a quick note on {{v:w_curriculum|curriculum}} design"
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "记牢了 {{v:w_curriculum|curriculum}}（课程体系 / syllabus），但针对“实证数据（evidence-based）”最精准的还是 {{v:w_empirical|empirical}}。",
              englishFull:
                "Good recall of {{v:w_curriculum|curriculum}} (syllabus), though {{v:w_empirical|empirical}} is the exact match for 'evidence-based'.",
              zhTranslation:
                "记住了 curriculum（课程体系），但对应“实证的”最精准的词是 empirical。"
            },
            nextNodeId: "sc3_coherent_polish"
          }
        ]
      },

      sc3_coherent_polish: {
        id: "sc3_coherent_polish",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch05_campus_cafe",
        mood: "relief",
        synonymTargetCue: "logical & smoothly connected",
        prompt: {
          bilingualMixed:
            "清晨 07:40，最后一遍润色！你想让段落衔接丝滑、逻辑自洽（正是雅思写作四大评分标准之一）。选出表达“连贯清晰的”核心词：",
          englishFull:
            "07:40 AM—final polish! Make sure your paragraphs flow smoothly and logically (an actual IELTS Writing rubric pillar). Pick the exact adjective:",
          zhTranslation:
            "清晨 07:40 最后润色！选出精准表达“逻辑连贯清晰的”雅思核心形容词："
        },
        options: [
          {
            id: "opt_s3_coherent",
            linkedWordId: "w_coherent",
            label: {
              bilingualMixed: "梳理过渡句，让全文论证更加 {{v:w_coherent|coherent}}",
              englishFull: "Tighten transitions so the whole argument feels {{v:w_coherent|coherent}}"
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "稳稳拿捏！{{v:w_coherent|coherent}}（逻辑连贯的，同 logical / well-structured）直接对应雅思写作评分项 Coherence & Cohesion。点击提交——绿勾弹出！",
              englishFull:
                "Nailed it! {{v:w_coherent|coherent}} (logical / well-structured) maps straight to IELTS Coherence & Cohesion. You hit Submit—green checkmark!",
              zhTranslation:
                "稳稳拿捏！coherent 直接对应雅思写作评分项“连贯与衔接”。论文顺利提交！"
            },
            nextNodeId: "end_campus_submitted"
          },
          {
            id: "opt_s3_scrutinize",
            linkedWordId: "w_scrutinize",
            label: {
              bilingualMixed: "梳理过渡句，让全文论证更加 {{v:w_scrutinize|scrutinize}}",
              englishFull: "Tighten transitions so the argument feels {{v:w_scrutinize|scrutinize}}"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "动词不能当形容词用哦～{{v:w_scrutinize|scrutinize}} 是“仔细审查”（examine closely），表达“连贯清晰”应该用 {{v:w_coherent|coherent}}。好在提交前及时修正了！",
              englishFull:
                "Part-of-speech slip! {{v:w_scrutinize|scrutinize}} is a verb ('examine closely'), while {{v:w_coherent|coherent}} means logically connected. Fixed just before upload!",
              zhTranslation:
                "scrutinize 是动词“严密审查”，表达“连贯清晰”要用形容词 coherent。提交前及时改好了！"
            },
            nextNodeId: "end_campus_submitted"
          },
          {
            id: "opt_s3_cite",
            linkedWordId: "w_cite",
            label: {
              bilingualMixed: "再核对一遍末尾的 {{v:w_cite|citation}} 列表后提交",
              englishFull: "Double-check every {{v:w_cite|citation}} before hitting submit"
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "好习惯！再次巩固了 {{v:w_cite|cite}}（引用），不过对应“逻辑连贯”的正解是 {{v:w_coherent|coherent}}。论文准时上传成功！",
              englishFull:
                "Smart habit reinforcing {{v:w_cite|cite}}, though {{v:w_coherent|coherent}} is the synonym for 'logically connected'. Paper uploaded on time!",
              zhTranslation:
                "顺手巩固了 cite（引用），对应“连贯清晰的”正解是 coherent。论文准时上传！"
            },
            nextNodeId: "end_campus_submitted"
          }
        ]
      },

      end_campus_submitted: {
        id: "end_campus_submitted",
        type: "ending",
        endingTitle: "清晨卡点通关 · Submitted with Distinction",
        endingRank: "S",
        sceneKey: "ch05_campus_cafe",
        mood: "relief",
        epilogue: {
          bilingualMixed:
            "窗外伦敦晨雾散去，屏幕弹出“Submitted at 08:12”。Toby 举起见底的咖啡杯致敬——这一夜你不仅保住了 GPA，还把 {{v:w_procrastinate|procrastinate}}、{{v:w_plagiarize|plagiarize}}、{{v:w_empirical|empirical}} 与 {{v:w_coherent|coherent}} 刻进了记忆里。",
          englishFull:
            "London's morning mist clears as 'Submitted at 08:12' flashes onscreen. Toby raises his empty mug—you saved your grade and locked in {{v:w_procrastinate|procrastinate}}, {{v:w_plagiarize|plagiarize}}, {{v:w_empirical|empirical}}, and {{v:w_coherent|coherent}}.",
          zhTranslation:
            "晨雾散去，屏幕弹出 08:12 提交成功。你保住了 GPA，也把整组学校教育核心雅思词牢牢记住了。"
        }
      }
    }
  },

  // ============================================================================
  // EPISODE 4: Ch.04 太空探索 — Signal from Europa (木卫二深空电报)
  // ============================================================================
  {
    schemaVersion: "1.0",
    id: "ep_ch04_europa_signal",
    chapterId: "ch04_space_exploration",
    source: "builtin",
    genre: "scifi",
    title: "木卫二深空电报 · Signal from Europa",
    subtitle: "Ch.04 太空探索 · 冰下海洋信号破译",
    estimatedMinutes: 3,
    targetWordIds: [
      "w_celestial",
      "w_orbit",
      "w_habitable",
      "w_transmit",
      "w_probe",
      "w_vacuum",
      "w_trajectory",
      "w_gravity"
    ],
    reviewWordIds: [],
    entryNodeId: "e1_orbit_watch",
    nodes: {
      e1_orbit_watch: {
        id: "e1_orbit_watch",
        type: "narration",
        beats: [
          {
            id: "eb1",
            sceneKey: "ch04_cover",
            mood: "neutral",
            speaker: { name: "旁白", role: "narrator" },
            text: {
              bilingualMixed:
                "2048 年深空哨站静静悬停在木卫二 {{v:w_orbit|orbit}} 之上。舷窗外是寂静无声的宇宙 {{v:w_vacuum|vacuum}}，木星巨大的条纹正缓缓升起。",
              englishFull:
                "In 2048, the outpost hangs silently in {{v:w_orbit|orbit}} above Europa. Beyond the glass lies the soundless {{v:w_vacuum|vacuum}} of space as Jupiter's bands rise.",
              zhTranslation:
                "2048 年深空哨站悬停在木卫二轨道之上，舷窗外是寂静无声的宇宙真空。"
            }
          },
          {
            id: "eb2",
            speaker: { name: "ARIA · 航电副官", role: "npc", avatarKey: "npc_aria" },
            mood: "clue",
            text: {
              bilingualMixed:
                "“指挥官，下潜至冰层下的无人 {{v:w_probe|probe}} 刚刚向我们 {{v:w_transmit|transmitted}} 了一组异常热液读数——这颗 {{v:w_celestial|celestial}} 星球冰盖下藏着温暖盐水！”",
              englishFull:
                "\"Commander, our subsurface {{v:w_probe|probe}} just {{v:w_transmit|transmitted}} warm hydrothermal readings—this {{v:w_celestial|celestial}} moon hides liquid ocean beneath its ice!\"",
              zhTranslation:
                "“指挥官，冰下无人探测器刚传回热液读数——这颗天体冰盖下藏着液态海洋！”"
            }
          }
        ],
        nextNodeId: "ec1_habitable_report"
      },

      ec1_habitable_report: {
        id: "ec1_habitable_report",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch04_cover",
        mood: "clue",
        synonymTargetCue: "livable / able to support life",
        prompt: {
          bilingualMixed:
            "地球总部请求立刻定性木卫二冰下洋环境：选出精准替代“livable（适宜生命存活的）”的雅思学术形容词回传电报：",
          englishFull:
            "Earth Mission Control demands an immediate classification. Relay the exact IELTS adjective for 'livable / able to support life':",
          zhTranslation:
            "地球总部要求定性木卫二冰下洋环境，选出精准替代“livable（宜居的）”的雅思形容词："
        },
        options: [
          {
            id: "opt_e1_habitable",
            linkedWordId: "w_habitable",
            label: {
              bilingualMixed: "电报：冰下热液区具备潜在 {{v:w_habitable|habitable}} 条件！",
              englishFull: "Signal: \"Subsurface vents confirm a {{v:w_habitable|habitable}} zone!\""
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "精准定性！{{v:w_habitable|habitable}}（宜居的、可维持生命的，同 livable）是雅思天文阅读超高频词。地球控制中心瞬间沸腾！",
              englishFull:
                "Exact terminology! {{v:w_habitable|habitable}} (livable / hospitable to life) is an IELTS astronomy staple. Mission Control erupts in applause!",
              zhTranslation:
                "精准定性！habitable 意为“宜居的、适宜生命存活的”，地球控制中心瞬间沸腾！"
            },
            nextNodeId: "ec2_trajectory_burn"
          },
          {
            id: "opt_e1_vacuum",
            linkedWordId: "w_vacuum",
            label: {
              bilingualMixed: "电报：冰下热液区处于 {{v:w_vacuum|vacuum}} 状态。",
              englishFull: "Signal: \"The vents confirm a {{v:w_vacuum|vacuum}} zone.\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "概念反了！{{v:w_vacuum|vacuum}} 是“真空”（void / airless space），完全没有液态水与气压，无法支撑宜居判断。",
              englishFull:
                "Wrong term! {{v:w_vacuum|vacuum}} means an airless void—the exact opposite of a life-supporting ocean.",
              zhTranslation:
                "vacuum 是“真空”，和宜居的液态海洋正好相反。"
            },
            nextNodeId: "ec2_trajectory_burn"
          },
          {
            id: "opt_e1_celestial",
            linkedWordId: "w_celestial",
            label: {
              bilingualMixed: "电报：冰下热液区属于 {{v:w_celestial|celestial}} 现象。",
              englishFull: "Signal: \"The vents confirm a {{v:w_celestial|celestial}} phenomenon.\""
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "记住了 {{v:w_celestial|celestial}}（天体的，cosmic），但总部问的是“能否支撑生命”，最精准的同义替换是 {{v:w_habitable|habitable}}。",
              englishFull:
                "Solid recall of {{v:w_celestial|celestial}} (cosmic), though {{v:w_habitable|habitable}} directly answers 'livable'.",
              zhTranslation:
                "巩固了 celestial（天体的），但对应“宜居的”最精准是 habitable。"
            },
            nextNodeId: "ec2_trajectory_burn"
          }
        ]
      },

      ec2_trajectory_burn: {
        id: "ec2_trajectory_burn",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch04_cover",
        mood: "tense",
        synonymTargetCue: "calculated flight path / course",
        prompt: {
          bilingualMixed:
            "警报！木星强大的 {{v:w_gravity|gravity}} 正在拉偏返航舱角度。你必须下令修正“预定飞行轨迹（flight path）”，选出 7.5 分核心名词：",
          englishFull:
            "Alert! Jupiter's fierce {{v:w_gravity|gravity}} is pulling the return capsule off-angle. Order a correction to its 'flight path / course':",
          zhTranslation:
            "警报！木星强引力正在拉偏返航舱，请选出对应“飞行轨迹（flight path）”的 7.5 分名词："
        },
        options: [
          {
            id: "opt_e2_trajectory",
            linkedWordId: "w_trajectory",
            label: {
              bilingualMixed: "点火 4 秒，修正返航舱 {{v:w_trajectory|trajectory}}！",
              englishFull: "Fire thrusters for 4 seconds to correct our {{v:w_trajectory|trajectory}}!"
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "教科书级指令！{{v:w_trajectory|trajectory}}（飞行轨迹，同 flight path / course）在航天和经济趋势文章里都极常见。返航舱稳稳切回安全航线！",
              englishFull:
                "Spot-on! {{v:w_trajectory|trajectory}} (flight path / course) shines in both space and economics essays. The capsule snaps back onto course!",
              zhTranslation:
                "精准指令！trajectory 即“飞行轨迹/发展走势”，返航舱稳稳切回安全航线！"
            },
            nextNodeId: "end_europa_clear"
          },
          {
            id: "opt_e2_probe",
            linkedWordId: "w_probe",
            label: {
              bilingualMixed: "点火 4 秒，修正返航舱 {{v:w_probe|probe}}！",
              englishFull: "Fire thrusters to correct our {{v:w_probe|probe}}!"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "词义偏移！{{v:w_probe|probe}} 是“无人探测器”，不是“飞行轨迹（trajectory）”。ARIA 紧急接管推力器拉正了航向。",
              englishFull:
                "Mismatch—{{v:w_probe|probe}} is the unmanned craft itself, not the flight path ({{v:w_trajectory|trajectory}}). ARIA corrects the burn just in time.",
              zhTranslation:
                "probe 是“探测器”，不是“轨道路径（trajectory）”。ARIA 及时帮你们拉正了航向。"
            },
            nextNodeId: "end_europa_clear"
          },
          {
            id: "opt_e2_orbit",
            linkedWordId: "w_orbit",
            label: {
              bilingualMixed: "点火 4 秒，调整环绕 {{v:w_orbit|orbit}} 高度。",
              englishFull: "Fire thrusters to adjust our {{v:w_orbit|orbit}}."
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "完全可行且巩固了 {{v:w_orbit|orbit}}（环绕轨道），不过对应“飞行轨迹（flight path）”的 7.5 分神词是 {{v:w_trajectory|trajectory}}！",
              englishFull:
                "Works well using {{v:w_orbit|orbit}}, though {{v:w_trajectory|trajectory}} is the Band 7.5 match for 'flight path'.",
              zhTranslation:
                "可行且巩固了 orbit，不过精准对应 flight path 的 7.5 分词是 trajectory。"
            },
            nextNodeId: "end_europa_clear"
          }
        ]
      },

      end_europa_clear: {
        id: "end_europa_clear",
        type: "ending",
        endingTitle: "深空来信 · Europa Logged",
        endingRank: "S",
        sceneKey: "ch04_cover",
        mood: "relief",
        epilogue: {
          bilingualMixed:
            "冰下样本数据顺利回传地球。你在木卫二轨道上收服了太空探索高频词——{{v:w_celestial|celestial}}、{{v:w_habitable|habitable}}、{{v:w_transmit|transmit}} 与 {{v:w_trajectory|trajectory}}。",
          englishFull:
            "Europa's telemetry beams cleanly back to Earth. Along the way, you mastered {{v:w_celestial|celestial}}, {{v:w_habitable|habitable}}, {{v:w_transmit|transmit}}, and {{v:w_trajectory|trajectory}}.",
          zhTranslation:
            "木卫二数据顺利传回地球，太空探索核心词群已收入你的真经词囊。"
        }
      }
    }
  },

  // ============================================================================
  // EPISODE 5: Ch.07 文化历史 — The Missing Folio (大英博物馆手稿)
  // ============================================================================
  {
    schemaVersion: "1.0",
    id: "ep_ch07_british_museum",
    chapterId: "ch07_culture_history",
    source: "builtin",
    genre: "mystery",
    title: "大英博物馆失窃手稿 · The Missing Folio",
    subtitle: "Ch.07 文化历史 · 午夜展厅真伪迷局",
    estimatedMinutes: 3,
    targetWordIds: [
      "w_artifact",
      "w_heritage",
      "w_excavate",
      "w_manuscript",
      "w_preserve",
      "w_chronicle",
      "w_dynasty",
      "w_replica"
    ],
    reviewWordIds: [],
    entryNodeId: "h1_gallery_night",
    nodes: {
      h1_gallery_night: {
        id: "h1_gallery_night",
        type: "narration",
        beats: [
          {
            id: "hb1",
            sceneKey: "ch07_cover",
            mood: "clue",
            speaker: { name: "旁白", role: "narrator" },
            text: {
              bilingualMixed:
                "闭馆后的伦敦博物馆展厅鸦雀无声。聚光灯下，一件十年前从沙漠古城 {{v:w_excavate|excavated}} 出土的古老 {{v:w_manuscript|manuscript}} 似乎被人动过。",
              englishFull:
                "After hours, the London museum gallery falls silent. Under amber glass, an ancient {{v:w_manuscript|manuscript}} {{v:w_excavate|excavated}} a decade ago looks subtly disturbed.",
              zhTranslation:
                "闭馆后的博物馆鸦雀无声，一件十年前发掘出土的古手稿似乎被人动过。"
            }
          },
          {
            id: "hb2",
            speaker: { name: "Dr. Patel · 策展馆长", role: "npc", avatarKey: "npc_prof" },
            mood: "tense",
            text: {
              bilingualMixed:
                "“这卷记录着失落 {{v:w_dynasty|dynasty}} 的 {{v:w_chronicle|chronicle}} 是镇馆级世界 {{v:w_heritage|heritage}}！快看看展柜里这件 {{v:w_artifact|artifact}} 还是不是原件！”",
              englishFull:
                "\"That {{v:w_chronicle|chronicle}} of a vanished {{v:w_dynasty|dynasty}} is priceless world {{v:w_heritage|heritage}}! Check whether the {{v:w_artifact|artifact}} inside is still the original!\"",
              zhTranslation:
                "“这卷记载失落王朝的编年史是无价文化遗产！快检查展柜里的文物还是不是真品！”"
            }
          }
        ],
        nextNodeId: "hc1_replica_reveal"
      },

      hc1_replica_reveal: {
        id: "hc1_replica_reveal",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch07_cover",
        mood: "tense",
        synonymTargetCue: "exact copy / duplicate",
        prompt: {
          bilingualMixed:
            "你在紫外灯下发现纸纤维太新了——真迹已经被调包成了高仿“精确复制品（exact copy）”！立刻向馆长指出真相：",
          englishFull:
            "Under UV light, the paper fibers glow too bright—someone swapped the original with an 'exact copy / duplicate'. Alert the curator:",
          zhTranslation:
            "紫外灯下纸纤维过新，原件已被调包成“精确复制品”，选出对应雅思高频名词："
        },
        options: [
          {
            id: "opt_h1_replica",
            linkedWordId: "w_replica",
            label: {
              bilingualMixed: "“展柜里是一份高精度 {{v:w_replica|replica}}，真迹在修复室里！”",
              englishFull: "\"The case holds a museum {{v:w_replica|replica}}—check the restoration vault!\""
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "一针见血！{{v:w_replica|replica}}（精确复制品，同 exact copy / facsimile）是博物馆与艺术类阅读的常客。果然，安保人员为了防潮提前把真迹锁进了恒温金库！",
              englishFull:
                "Bullseye! {{v:w_replica|replica}} (exact copy / duplicate) appears constantly in IELTS museum passages. Sure enough, staff moved the original into climate storage!",
              zhTranslation:
                "一针见血！replica 就是“精确复制品”，原来工作人员提前把真迹移进了恒温金库！"
            },
            nextNodeId: "hc2_preserve_protocol"
          },
          {
            id: "opt_h1_chronicle",
            linkedWordId: "w_chronicle",
            label: {
              bilingualMixed: "“展柜里是一份 {{v:w_chronicle|chronicle}}，快报警！”",
              englishFull: "\"The case holds a {{v:w_chronicle|chronicle}}—call security!\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "词义跑偏啦！{{v:w_chronicle|chronicle}} 指“编年史/历史记录”，并不能表达“被替换的复制品（replica）”。",
              englishFull:
                "Not quite—{{v:w_chronicle|chronicle}} means a historical record, not a duplicate ({{v:w_replica|replica}}).",
              zhTranslation:
                "chronicle 是“编年史”，不能表达“复制品（replica）”。"
            },
            nextNodeId: "hc2_preserve_protocol"
          },
          {
            id: "opt_h1_heritage",
            linkedWordId: "w_heritage",
            label: {
              bilingualMixed: "“展柜里是一份 {{v:w_heritage|heritage}}，先封锁展厅！”",
              englishFull: "\"The case holds a {{v:w_heritage|heritage}}—seal the hall!\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "{{v:w_heritage|heritage}} 是不可数名词“文化遗产”（legacy），不表示“复制品”。好在馆长查完调拨单虚惊一场！",
              englishFull:
                "{{v:w_heritage|heritage}} means cultural legacy—not an exact copy ({{v:w_replica|replica}}). Thankfully the curator checks the transfer log!",
              zhTranslation:
                "heritage 是“文化遗产”，不是“复制品”。好在馆长查了调拨单发现虚惊一场。"
            },
            nextNodeId: "hc2_preserve_protocol"
          }
        ]
      },

      hc2_preserve_protocol: {
        id: "hc2_preserve_protocol",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch07_cover",
        mood: "relief",
        synonymTargetCue: "conserve / keep intact against decay",
        prompt: {
          bilingualMixed:
            "虚惊一场！你在交接日志上签下恒温恒湿批注：以后雨季展品必须转移以“妥善保存（conserve）”。选出对应核心动词：",
          englishFull:
            "False alarm! Sign the humidity log: fragile scrolls must be vaulted during storms to 'conserve / protect against decay':",
          zhTranslation:
            "虚惊一场！在日志签注雨季必须转移文物以“妥善保存（conserve）”，选出对应动词："
        },
        options: [
          {
            id: "opt_h2_preserve",
            linkedWordId: "w_preserve",
            label: {
              bilingualMixed: "批准转移方案，妥善 {{v:w_preserve|preserve}} 珍稀古手稿",
              englishFull: "Approve vault rotation to {{v:w_preserve|preserve}} rare scrolls"
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "完美落笔！{{v:w_preserve|preserve}}（保护、妥善保存，同 conserve / safeguard）与 {{v:w_heritage|heritage}}、{{v:w_artifact|artifact}} 组成雅思历史文化黄金铁三角！",
              englishFull:
                "Classic IELTS pairing! {{v:w_preserve|preserve}} (conserve / safeguard) pairs seamlessly with {{v:w_heritage|heritage}} and {{v:w_artifact|artifact}}!",
              zhTranslation:
                "完美！preserve 是雅思文化保护话题最高频动词，与 heritage、artifact 黄金搭配！"
            },
            nextNodeId: "end_museum_safe"
          },
          {
            id: "opt_h2_excavate",
            linkedWordId: "w_excavate",
            label: {
              bilingualMixed: "批准转移方案，重新 {{v:w_excavate|excavate}} 珍稀古手稿",
              englishFull: "Approve rotation to {{v:w_excavate|excavate}} rare scrolls"
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "{{v:w_excavate|excavate}} 是“从地下考古发掘”（unearth），已经在博物馆里的文物需要的是 {{v:w_preserve|preserve}}（妥善保存）！",
              englishFull:
                "{{v:w_excavate|excavate}} means digging relics out of the earth—already inside the museum, you want {{v:w_preserve|preserve}}!",
              zhTranslation:
                "excavate 是“考古发掘”，在馆内保护文物应该用 preserve。"
            },
            nextNodeId: "end_museum_safe"
          },
          {
            id: "opt_h2_artifact",
            linkedWordId: "w_artifact",
            label: {
              bilingualMixed: "记录在案：恒温保护所有 {{v:w_artifact|artifacts}}",
              englishFull: "Log: keep every {{v:w_artifact|artifact}} in climate vaults"
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "再次巩固了 {{v:w_artifact|artifact}}（历史文物），而精准对应“conserve（保存）”的动词是 {{v:w_preserve|preserve}}。",
              englishFull:
                "Reinforces {{v:w_artifact|artifact}} nicely, while {{v:w_preserve|preserve}} is the exact verb for 'conserve'.",
              zhTranslation:
                "巩固了 artifact（文物），对应 conserve 的动词是 preserve。"
            },
            nextNodeId: "end_museum_safe"
          }
        ]
      },

      end_museum_safe: {
        id: "end_museum_safe",
        type: "ending",
        endingTitle: "真迹归位 · Heritage Intact",
        endingRank: "S",
        sceneKey: "ch07_cover",
        mood: "relief",
        epilogue: {
          bilingualMixed:
            "手稿安然躺在恒温金库中。你解开了午夜展厅迷局，也把 {{v:w_artifact|artifact}}、{{v:w_excavate|excavate}}、{{v:w_replica|replica}} 与 {{v:w_preserve|preserve}} 牢牢收入词囊。",
          englishFull:
            "The folio rests safely in the climate vault. You solved the midnight museum puzzle and mastered {{v:w_artifact|artifact}}, {{v:w_excavate|excavate}}, {{v:w_replica|replica}}, and {{v:w_preserve|preserve}}.",
          zhTranslation:
            "手稿安然归位，你解开了博物馆迷局并掌握了整组文化历史核心词。"
        }
      }
    }
  },

  // ============================================================================
  // EPISODE 6: Ch.16 社会经济 — City Meltdown (金融城 48 小时)
  // ============================================================================
  {
    schemaVersion: "1.0",
    id: "ep_ch16_london_fintech",
    chapterId: "ch16_society_economy",
    source: "builtin",
    genre: "business",
    title: "金融城 48 小时 · City Meltdown",
    subtitle: "Ch.16 社会经济 · 董事会融资保卫战",
    estimatedMinutes: 3,
    targetWordIds: [
      "w_inflation",
      "w_recession",
      "w_lucrative",
      "w_deficit",
      "w_monopoly",
      "w_subsidy",
      "w_volatile",
      "w_revenue"
    ],
    reviewWordIds: [],
    entryNodeId: "f1_boardroom_open",
    nodes: {
      f1_boardroom_open: {
        id: "f1_boardroom_open",
        type: "narration",
        beats: [
          {
            id: "fb1",
            sceneKey: "ch16_cover",
            mood: "tense",
            speaker: { name: "旁白", role: "narrator" },
            text: {
              bilingualMixed:
                "伦敦金融城 32 层会议室灯火通明。今年高企的 {{v:w_inflation|inflation}} 和迫近的经济 {{v:w_recession|recession}} 让投资人神经紧绷。",
              englishFull:
                "Lights burn late on the 32nd floor of London's financial district. Stubborn {{v:w_inflation|inflation}} and a looming {{v:w_recession|recession}} have rattled every investor.",
              zhTranslation:
                "伦敦金融城 32 层灯火通明，高通胀与迫近的衰退让投资人神经紧绷。"
            }
          },
          {
            id: "fb2",
            speaker: { name: "Vera · 财务总监", role: "npc", avatarKey: "npc_vera" },
            mood: "clue",
            text: {
              bilingualMixed:
                "“上季度研发投入导致账面出现短期 {{v:w_deficit|deficit}}，但我们拿到了新能源政府 {{v:w_subsidy|subsidy}}，且核心订阅 {{v:w_revenue|revenue}} 涨了 40%——巨头想靠 {{v:w_monopoly|monopoly}} 压价已经失灵了！”",
              englishFull:
                "\"R&D created a short-term {{v:w_deficit|deficit}}, yet we won a clean-tech state {{v:w_subsidy|subsidy}} and grew core {{v:w_revenue|revenue}} by 40%—the rival's {{v:w_monopoly|monopoly}} is cracking!\"",
              zhTranslation:
                "“研发造成短期赤字，但我们拿到了政府补贴且核心营收大涨 40%，对手的垄断正在瓦解！”"
            }
          }
        ],
        nextNodeId: "fc1_volatile_pitch"
      },

      fc1_volatile_pitch: {
        id: "fc1_volatile_pitch",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch16_cover",
        mood: "tense",
        synonymTargetCue: "unstable / swinging unpredictably",
        prompt: {
          bilingualMixed:
            "主投基金合伙人发难：“大盘如此剧烈动荡（unstable），凭什么现在加注？”请用最地道的 7.5 分金融词回应行情波动：",
          englishFull:
            "The lead partner pushes back: 'Why double down when markets are so unstable?' Answer with the Band 7.5 financial adjective for 'turbulent / unpredictable':",
          zhTranslation:
            "投资人质疑市场如此“动荡剧烈波动（unstable）”，选出 7.5 分金融形容词回应："
        },
        options: [
          {
            id: "opt_f1_volatile",
            linkedWordId: "w_volatile",
            label: {
              bilingualMixed: "“正因市场 {{v:w_volatile|volatile}}，刚需订阅现金流才最稀缺！”",
              englishFull: "\"Precisely because markets are {{v:w_volatile|volatile}}, recurring cashflow wins!\""
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "气场全开！{{v:w_volatile|volatile}}（剧烈波动的、动荡不定的，同 unstable / turbulent）是《经济学人》与雅思财经阅读最爱的 7.5 分词。合伙人频频点头！",
              englishFull:
                "Executive poise! {{v:w_volatile|volatile}} (unstable / turbulent) is a signature Band 7.5 finance word. The partner nods appreciatively!",
              zhTranslation:
                "气场全开！volatile 是金融高频 7.5 分词，合伙人频频点头！"
            },
            nextNodeId: "fc2_lucrative_close"
          },
          {
            id: "opt_f1_deficit",
            linkedWordId: "w_deficit",
            label: {
              bilingualMixed: "“正因市场 {{v:w_deficit|deficit}}，我们才要融资。”",
              englishFull: "\"Because markets are {{v:w_deficit|deficit}}, we need funding.\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "{{v:w_deficit|deficit}} 是名词“赤字/亏空”（shortfall），既不能当形容词，也不表示“波动剧烈（volatile）”哦！",
              englishFull:
                "{{v:w_deficit|deficit}} is a noun meaning shortfall—not an adjective for market swings ({{v:w_volatile|volatile}}).",
              zhTranslation:
                "deficit 是名词“赤字/亏空”，表达行情剧烈波动要用形容词 volatile。"
            },
            nextNodeId: "fc2_lucrative_close"
          },
          {
            id: "opt_f1_subsidy",
            linkedWordId: "w_subsidy",
            label: {
              bilingualMixed: "“不用担心，我们还有一笔政府 {{v:w_subsidy|subsidy}} 托底。”",
              englishFull: "\"Don't worry—our state {{v:w_subsidy|subsidy}} cushions the risk.\""
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "商业回应挺机智且巩固了 {{v:w_subsidy|subsidy}}（补贴），不过精准替换“unstable / turbulent”的高分词是 {{v:w_volatile|volatile}}。",
              englishFull:
                "Smart pitch reinforcing {{v:w_subsidy|subsidy}}, though {{v:w_volatile|volatile}} directly paraphrases 'unstable'.",
              zhTranslation:
                "顺手巩固了 subsidy（补贴），对应 unstable 的精准词是 volatile。"
            },
            nextNodeId: "fc2_lucrative_close"
          }
        ]
      },

      fc2_lucrative_close: {
        id: "fc2_lucrative_close",
        type: "choice",
        challengeKind: "synonym_puzzle",
        sceneKey: "ch16_cover",
        mood: "clue",
        synonymTargetCue: "highly profitable / high-margin",
        prompt: {
          bilingualMixed:
            "最后一页 PPT 决定签字！向董事会亮出欧洲绿电大单，选出精准替代“highly profitable（利润极其丰厚的）”的高分词：",
          englishFull:
            "Final slide before signing! Unveil the European clean-grid contract using the sharp IELTS adjective for 'highly profitable':",
          zhTranslation:
            "最后一页 PPT 亮出欧洲大单，选出精准替代“highly profitable（利润丰厚的）”的雅思词："
        },
        options: [
          {
            id: "opt_f2_lucrative",
            linkedWordId: "w_lucrative",
            label: {
              bilingualMixed: "“我们刚签下一份十年期 {{v:w_lucrative|lucrative}} 欧洲电网合同！”",
              englishFull: "\"We just signed a ten-year {{v:w_lucrative|lucrative}} European grid deal!\""
            },
            outcome: "optimal",
            feedback: {
              bilingualMixed:
                "一锤定音！{{v:w_lucrative|lucrative}}（利润丰厚的，同 profitable / high-margin）瞬间拿下投资意向书！",
              englishFull:
                "Deal closed! {{v:w_lucrative|lucrative}} (profitable / high-margin) seals the term sheet on the spot!",
              zhTranslation:
                "一锤定音！lucrative 意为“利润丰厚的”，成功拿下投资签字！"
            },
            nextNodeId: "end_fintech_funded"
          },
          {
            id: "opt_f2_recession",
            linkedWordId: "w_recession",
            label: {
              bilingualMixed: "“我们刚签下一份 {{v:w_recession|recession}} 欧洲合同！”",
              englishFull: "\"We signed a {{v:w_recession|recession}} European deal!\""
            },
            outcome: "trap",
            feedback: {
              bilingualMixed:
                "千万别说反！{{v:w_recession|recession}} 是“经济衰退”（downturn），利润丰厚要用 {{v:w_lucrative|lucrative}}！",
              englishFull:
                "Careful! {{v:w_recession|recession}} means economic downturn—you definitely meant {{v:w_lucrative|lucrative}}!",
              zhTranslation:
                "recession 是“经济衰退”，利润丰厚要用 lucrative！"
            },
            nextNodeId: "end_fintech_funded"
          },
          {
            id: "opt_f2_revenue",
            linkedWordId: "w_revenue",
            label: {
              bilingualMixed: "“这份欧洲合同将让公司年度 {{v:w_revenue|revenue}} 翻倍！”",
              englishFull: "\"This European contract doubles our annual {{v:w_revenue|revenue}}!\""
            },
            outcome: "acceptable",
            feedback: {
              bilingualMixed:
                "说服力很强且巩固了 {{v:w_revenue|revenue}}（总营收），而直接同义替换“profitable”的 7.5 分形容词是 {{v:w_lucrative|lucrative}}。",
              englishFull:
                "Persuasive use of {{v:w_revenue|revenue}}, while {{v:w_lucrative|lucrative}} is the exact synonym for 'profitable'.",
              zhTranslation:
                "巩固了 revenue（营收），对应 profitable 的形容词是 lucrative。"
            },
            nextNodeId: "end_fintech_funded"
          }
        ]
      },

      end_fintech_funded: {
        id: "end_fintech_funded",
        type: "ending",
        endingTitle: "敲定融资 · Series B Secured",
        endingRank: "S",
        sceneKey: "ch16_cover",
        mood: "relief",
        epilogue: {
          bilingualMixed:
            "泰晤士河畔亮起晨光，投资意向书正式落印。这一战你把 {{v:w_inflation|inflation}}、{{v:w_deficit|deficit}}、{{v:w_volatile|volatile}} 与 {{v:w_lucrative|lucrative}} 全部打磨成了职场与雅思双料利器。",
          englishFull:
            "Dawn breaks over the Thames as the term sheet is signed. You turned {{v:w_inflation|inflation}}, {{v:w_deficit|deficit}}, {{v:w_volatile|volatile}}, and {{v:w_lucrative|lucrative}} into sharp IELTS weapons.",
          zhTranslation:
            "晨光亮起，融资顺利落地，社会经济核心高频词已全部掌握。"
        }
      }
    }
  }
];
