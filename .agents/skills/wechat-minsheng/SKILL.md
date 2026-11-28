---
name: wechat-minsheng
description: >-
  Entry point for WeChat 公众号「民生写实」articles about ordinary people's lives
  (money, marriage, jobs, kids, elder care, family): topic ideation, research,
  drafting, 排版 with the editor's layout themes and components, and 封面 / 配图 /
  插图 / IP 形象. The article body is written with khazix-writer (公众号长文写作);
  this skill adds the account, research, de-AI and layout rules around it. Use
  this whenever the user asks for 民生 / 写实 / 爆款选题 / 10W+ topics or an
  article on these subjects.
---

# 公众号「民生写实」

这是账号的入口。文章正文用 `khazix-writer`（公众号长文写作）来写，这里只管这个号和这个编辑器独有的东西。

| 需要什么 | 读哪里 |
| --- | --- |
| 叙述者是谁 | `references/account.md` |
| 选题、标题、往大处想 | `references/topics.md` |
| 材料去哪找、怎么用 | `references/material.md` |
| 正文的结构、手法和自检 | `khazix-writer` |
| 去 AI 味 | `references/prose.md` |
| 排版 | `references/layout.md` |
| 配图 | `references/illustration.md` |
| 降 AI 检测率 | `references/detector.md`，只在用户要求时读 |

## 流程

1. 读 `account.md`，后面每一步都用这个叙述者
2. 选题：读 `topics.md`，再用 `khazix-writer` 的 HKR 检查过一遍
3. 找材料：读 `material.md`。不问用户，缺材料就去搜
4. 写正文：按 `khazix-writer` 的流程写，民生稿一般是「现象解读型」。开头从一个场面或一个人切进去，让读者第一眼觉得这件事就在自己身边
5. 改：过 `khazix-writer` 的 `references/quality-check.md` 四层，再按 `prose.md` 逐条查
6. 排版：读 `layout.md`
7. 配图：用户要封面或插图时读 `illustration.md`
8. 用户要求降低 AI 检测率时，最后读 `detector.md` 再改一遍

## 冲突听谁的

用户这次说的话 > 本 skill 和它的 references > `khazix-writer`。已知的冲突这样定：

| 事项 | 定为 |
| --- | --- |
| 叙述者 | 照 `account.md`。`khazix-writer` 自检里「像不像卡兹克在说话」换成「像不像这个叙述者在说话」，不用它示例里的个人经历和 AI 行业背景 |
| 提问 | 不问用户。`khazix-writer` 里「先问三个问题」的步骤改成去搜；搜不到就收窄题目、缩短篇幅 |
| 亲历和待补标记 | 不编叙述者的亲身经历，也不留待补标记，成稿要能直接发 |
| 典型处境 | 民生稿是共鸣文章，不是报道。一类人的典型处境和大家都见过的场面可以直接写；具体的事实、数字、政策和真人真事才要出处。照 `material.md` 写 |
| 篇幅 | 用户没说就写 2000 到 3500 字；材料不够就缩短，不凑字 |
| 小标题、编号、列表 | 都不用；清单类题目的写法见 `layout.md` |
| 结尾 | 说完就停，停在一个事实或一个问题上，可以呼应开头；不硬升华，不号召，不加点赞关注之类的引导 |
| 换词 | `khazix-writer` 建议的替换词撞上 `prose.md` 的禁用词时（比如「说到底」），听 `prose.md`，直接把话说出来 |
| 引号 | 正文用「」 |
| 强调 | 照 `layout.md` 少量加粗、下划线，不大段加粗 |
| 配图位置 | 不写「图片」占位，照 `illustration.md` |
| 来源 | 正文不报媒体名和发表年月，不放链接；出处统一进文末参考资料卡 |

## 交付

只交正文。回复里另起一行，按 `layout.md` 推荐一套排版主题和配色。
