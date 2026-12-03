export type ActIndex = 1 | 2 | 3;

export type ObjectKind = 'bowl' | 'flashlight' | 'envelope' | 'phone' | 'photo';

export interface ActTitleInfo {
  act: ActIndex;
  title: string;
  skyLabel: string;
}

export interface FragmentDef {
  id: string;
  act: ActIndex;
  objectKind: ObjectKind;
  shortTitle: string;
  text: string;
}

export const STORY_TITLE = '正午之前';
export const ENTRY_CTA = '起飞';

export const UI_COPY = {
  collectionTitle: '收集册',
  uncollected: '未收集',
  tapContinue: '轻触继续',
  tapReturn: '轻触返回',
} as const;

export const ACT_TITLE_DURATION_S = 3;

export const INTRO_CARDS: readonly string[] = [
  '二十六岁这年，我和同学合伙的小设计工作室还是散了。退完租，把最后几箱东西搬回出租屋，天已经擦黑。',
  '手机屏幕亮了又暗，家里的消息我一条没回，顺手静音扣在桌上。靠着纸箱坐了一会儿，眼皮沉得抬不起来。',
  '再睁眼，我开上了小时候那架红飞机，底下是一片望不到头的海，海面上浮着几点熟悉的微光。',
];

export const ACT_TITLES: readonly ActTitleInfo[] = [
  { act: 1, title: '第一幕　少年', skyLabel: '黄昏' },
  { act: 2, title: '第二幕　青年', skyLabel: '入夜' },
  { act: 3, title: '第三幕　二十六岁', skyLabel: '清晨' },
];

export const FRAGMENTS: readonly FragmentDef[] = [
  // 第一幕 · 少年
  {
    id: 'act1_bowl',
    act: 1,
    objectKind: 'bowl',
    shortTitle: '反扣瓷碗',
    text: '放学晚的时候，灶上总反扣着一只厚白瓷碗，掀开底下还冒着热气。妈在里屋听见动静，隔着门喊一句汤凉了自己热，我胡乱扒拉两口就溜回房间玩去了，连碗都没顾上收。',
  },
  {
    id: 'act1_flashlight',
    act: 1,
    objectKind: 'flashlight',
    shortTitle: '铁壳手电',
    text: '老楼夏天开着空调爱跳闸，一停电爸就拎着掉漆的铁壳手电去楼道查闸盒，让我举着照亮。光柱里全是浮灰，屋里空调没关，闸一推又弹回来，他抹着汗硬说是楼里线路老化。',
  },
  {
    id: 'act1_envelope',
    act: 1,
    objectKind: 'envelope',
    shortTitle: '标年份的信封',
    text: '抽屉里摞着一叠牛皮纸信封，水电票、保修单，连我画歪揉成团的草图都在里头。爸用手掌把皱纸一点点压平，拿铅笔在封皮标上年份，齐齐整整收进去。',
  },
  {
    id: 'act1_phone',
    act: 1,
    objectKind: 'phone',
    shortTitle: '直板按键机',
    text: '爸换了部直板按键机，晚饭后我俩抢着玩贪吃蛇。他老把蛇撞死在墙边，输了两局就把机子往我怀里一塞，起身去洗碗，走到厨房门口又回头探看我的分数。',
  },
  {
    id: 'act1_photo',
    act: 1,
    objectKind: 'photo',
    shortTitle: '海边合照',
    text: '客厅柜子上摆着张海边合照。那天海风大，我蹲在最前头，光顾着举起手里那架红色塑料小飞机玩得起劲，快门按下去都没抬头看镜头。',
  },

  // 第二幕 · 青年
  {
    id: 'act2_bowl',
    act: 2,
    objectKind: 'bowl',
    shortTitle: '饭桌上的碗',
    text: '妈又往我碗里拨菜，念叨外头油不好，顺口劝我别老往外地跑。我把碗往桌上一顿，说别总拿吃饭管我。她举在半空的筷子停了一下，收回碗边没再出声。',
  },
  {
    id: 'act2_flashlight',
    act: 2,
    objectKind: 'flashlight',
    shortTitle: '水槽下的手电',
    text: '晚归看见爸架着铁壳手电蹲在水槽下拧漏水接头，地上垫着报纸。我问怎么不叫人换新的，他说缠两圈生料带还能顶两年。我进了屋，憋着劲以后绝不这么凑合过。',
  },
  {
    id: 'act2_envelope',
    act: 2,
    objectKind: 'envelope',
    shortTitle: '压底的信封',
    text: '辞职去外地开工作室那天，爸往我包里塞了只牛皮纸信封，说先拿着周转。我推了两回没推掉，只说前期账都算好了用不上，到了外地原封不动压进了抽屉最底。',
  },
  {
    id: 'act2_phone',
    act: 2,
    objectKind: 'phone',
    shortTitle: '静音的手机',
    text: '手机一天到晚捏在手里，改稿群、约饭、开黑回得飞快。家里弹来视频时正赶上和甲方对方案，我顺手按掉开了静音，散场后只回一句忙完了，改天打。',
  },
  {
    id: 'act2_photo',
    act: 2,
    objectKind: 'photo',
    shortTitle: '卷边合照',
    text: '难得放假回趟家，客厅柜子上还摆着那张泛黄卷边的海边合照。行李往旁边一搁，我低头回着工作消息，只拿余光扫过一眼，转身进了自己房间。',
  },

  // 第三幕 · 二十六岁
  {
    id: 'act3_bowl',
    act: 3,
    objectKind: 'bowl',
    shortTitle: '泡面碗',
    text: '水槽里泡着没洗的泡面碗。妈发消息问晚饭吃什么，我翻出上个月的菜图发过去。她很快回一句多吃青菜、别总点外卖，隔了半分钟又发来一张刚炖好的排骨汤。',
  },
  {
    id: 'act3_flashlight',
    act: 3,
    objectKind: 'flashlight',
    shortTitle: '楼道里的手电',
    text: '为省房租换了间老小区单间，有晚煮面跳了闸。我摸出杂物箱里的手电去楼道查闸盒，光柱里浮起细灰，合了两回才卡住，收起手电时手心沾了一层灰。',
  },
  {
    id: 'act3_envelope',
    act: 3,
    objectKind: 'envelope',
    shortTitle: '拆开的信封',
    text: '工作室退租结完账，押金扣完没剩几个钱。回屋清抽屉，翻出压在最底、早就忘了的那只牛皮纸信封，拆开时橡皮筋发黏脆断，厚厚一沓新旧钞票散在桌上。',
  },
  {
    id: 'act3_phone',
    act: 3,
    objectKind: 'phone',
    shortTitle: '未读语音',
    text: '退掉最后几个对接群和合伙群，手机彻底静了下来，一天也没亮几回。锁屏上只剩家里隔两天发来的降温提醒和养生图，还有一条妈发来的语音，红点一直亮着。',
  },
  {
    id: 'act3_photo',
    act: 3,
    objectKind: 'photo',
    shortTitle: '相册底图',
    text: '相册划到最底，翻出从前对着柜子拍下的那张海边合照，相纸已发黄卷边。我蹲在前头举着红飞机，爸靠在我迎风那侧，妈扶着我的肩膀笑着看我，两人都没看镜头。',
  },
];

export const ENDING_CARDS: readonly string[] = [
  '正午的太阳从窗帘缝漏进来，照在脸上，我醒了。屋里还是昨晚那堆没拆完的纸箱。',
  '起身拉开窗帘，把水槽里泡着的泡面碗洗净，顺手把靠墙的两个纸箱重新封好。',
  '把桌上的手机翻过来解除静音，给家里拨了视频。响了两声就接通了，镜头晃了一下，妈在灶台边探出头问：吃过午饭没有。',
  '我顿了两秒，说还没。话到嘴边停了一下，才说工作室关了，过两天想回家歇一阵。妈转身把灶上的火拧小。爸在旁边探过半个头：房子退了没有？买好票说一声，到时候可以去接你。',
];

/** By gameplay spec: ~6 chars/sec + 2 s padding, min 4 s for short lines. */
export function cardDurationSeconds(text: string): number {
  const len = text.trim().length;
  return Math.max(4, len / 6 + 2);
}

export function getActTitle(act: ActIndex): ActTitleInfo {
  return ACT_TITLES[act - 1]!;
}
