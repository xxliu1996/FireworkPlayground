import { Cake, Firecrackers, Fountain, Rocket } from './items';
import { Bees, Dog, GroundBees, Hen } from './critters';
import { Clouds, Football } from './showpieces';
import { Ballet, GoldenTree, Jellyfish, Loulan, Meteor, Windmill, ZFan } from './barrages';
import type { Firework } from './Firework';
import type { World } from './world';

export type Mode = 'hold' | 'throw' | 'insert' | 'place' | 'hang';
export const KINDS = ['升空', '地面', '响炮', '手持', '趣味'] as const;
export interface Entry {
  id: string; name: string; kind: (typeof KINDS)[number];
  /** 占地半径，默认 0.24 */
  r?: number;
  /** 凑近看时：离多远、眼睛多高、看向多高（相对烟花） */
  near?: [number, number, number]; mode: Mode; verb: string; about: string; hint: string;
  create?: (w: World) => Firework;
}

export const CATALOG: Entry[] = [
  { id: 'sparkler', name: '仙女棒', kind: '手持', mode: 'hold', verb: '挥舞', about: '细铁丝裹着药粉，烧起来像一团金色松针，拿在手里不炸不响。', hint: '按住就点着，晃一晃，可以在空中写字' },
  { id: 'snapper', name: '摔炮', kind: '响炮', mode: 'throw', verb: '投掷', about: '白纸拧成的小包，不用点火，摔在地上就“啪”一声。', hint: '对准地面点一下就扔；按久一点扔得更远' },
  { id: 'rocket', name: '窜天猴', kind: '升空', mode: 'insert', verb: '插放', about: '绑着竹签的小火箭，带哨口，尖叫着蹿上天再炸开。', hint: '点一下雪地插上去，拖“角度”可以让它斜着飞', create: (w) => new Rocket(w) },
  { id: 'fountain', name: '银色喷泉', kind: '地面', near: [2.3, 1.2, 0.8], mode: 'place', verb: '摆放', about: '锥形纸筒，喷出两三米高的银色火树，落地还会弹起火星。', hint: '点一下地面放下，多摆几个会互相点燃', create: (w) => new Fountain(w) },
  { id: 'crackers', name: '大地红', kind: '响炮', near: [2, 1.45, -1.1], mode: 'hang', verb: '悬挂', about: '两百多颗小红炮编成一挂，从下往上炸，满地红纸图个吉利。', hint: '点一下右边的竹竿，把鞭炮挂上去', create: (w) => new Firecrackers(w) },
  { id: 'cake', name: '组合礼花', kind: '升空', r: 0.42, mode: 'place', verb: '摆放', about: '十六发一盒，一根引线连着放，最后几发一起上天。', hint: '点一下地面放下，然后抬头看天', create: (w) => new Cake(w) },
  { id: 'clouds', name: '七彩祥云', kind: '升空', r: 0.42, mode: 'place', verb: '摆放', about: '每颗星都拖着一束彩色烟丝，四轮齐射，在天上铺成一条彩云。', hint: '点一下地面放下，然后抬头看天', create: (w) => new Clouds(w) },
  { id: 'football', name: '动感足球', kind: '地面', near: [1.7, 0.95, 0.32], mode: 'place', verb: '摆放', about: '先透红光冒烟，再边转边喷、整圈放射，顶上开花，最后开炸。', hint: '点一下地面放下，一共五个花样，别急着走', create: (w) => new Football(w) },
  { id: 'meteor', name: '流星', kind: '升空', r: 0.42, mode: 'place', verb: '摆放', about: '三发大弹在高处散开，上百颗蓝头流星拖着金线，一直落到地面。', hint: '点一下地面放下，然后抬头，等流星落下来', create: (w) => new Meteor(w) },
  { id: 'windmill', name: '风车', kind: '地面', near: [3.3, 1.35, 1.0], r: 0.3, mode: 'place', verb: '立放', about: '杆子上一绿一紫两个转盘，方向相反地转，越转越快，喷成一个大银盘。', hint: '点一下地面立起来，离它远一点看更圆', create: (w) => new Windmill(w) },
  { id: 'jellyfish', name: '水母', kind: '升空', r: 0.4, mode: 'place', verb: '飞天', about: '一盘三十只小纸伞打着旋升空，火星往下罩，像一群水母往上游。', hint: '点一下地面放下，它们会一只接一只飞起来', create: (w) => new Jellyfish(w) },
  { id: 'zfan', name: 'Z型特效彩花束', kind: '升空', r: 0.46, mode: 'place', verb: '摆放', about: '一百多发走 Z 字来回扫，底下青绿、中间橙、顶上紫，叠成一把彩扇。', hint: '点一下地面放下，看它左右来回扫', create: (w) => new ZFan(w) },
  { id: 'ballet', name: '春天芭蕾', kind: '升空', r: 0.44, mode: 'place', verb: '摆放', about: '左一下右一下轮流开，绿雾打底，橙焰居中，蓝星成团，最后齐放谢幕。', hint: '点一下地面放下，最后有一次齐放', create: (w) => new Ballet(w) },
  { id: 'goldentree', name: '七彩黄金树', kind: '升空', r: 0.5, mode: 'place', verb: '摆放', about: '五根彩色火柱立成树干，顶上炸开，长出金、红、蓝、绿的弯枝。', hint: '点一下地面放下，一共长三次', create: (w) => new GoldenTree(w) },
  { id: 'loulan', name: '楼兰三色', kind: '升空', r: 0.56, mode: 'place', verb: '摆放', about: '五道光柱下绿、中橙、上紫，柱头开红花，最高处是一片金色爆裂。', hint: '点一下地面放下，五个炮台会一起开火', create: (w) => new Loulan(w) },
  { id: 'bees', name: '小蜜蜂', kind: '升空', near: [1.6, 0.95, 0.15], mode: 'place', verb: '飞天', about: '黄纸翅膀穿着小药筒，先在地上打转，再拖着火花飞起来。', hint: '点一下地面放一把，转够了就接连起飞', create: (w) => new Bees(w) },
  { id: 'spinners', name: '地转蜜蜂', kind: '地面', near: [1.6, 1.05, 0.05], mode: 'place', verb: '地转', about: '小圆饼一点就疯转，红、绿、白三种颜色满地乱窜。', hint: '点一下地面放一把，会变着颜色满地乱窜', create: (w) => new GroundBees(w) },
  { id: 'hen', name: '母鸡下蛋', kind: '趣味', near: [0.88, 0.46, 0.24], mode: 'place', verb: '摆放', about: '纸板母鸡一边啸叫一边使劲，从屁股里吹出一个气球“蛋”。', hint: '点一下地面放下，再点它一下就能凑近看', create: (w) => new Hen(w) },
  { id: 'dog', name: '小狗拉屎', kind: '趣味', near: [0.92, 0.55, 0.2], mode: 'place', verb: '摆放', about: '点着小狗的屁股，会慢慢挤出一条弯弯曲曲的黑灰“蛇”。', hint: '点一下地面放下，再点它一下就能凑近看', create: (w) => new Dog(w) },
];
