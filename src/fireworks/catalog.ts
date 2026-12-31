import { Cake, Firecrackers, Fountain, Rocket } from './items';
import { Bees, Dog, GroundBees, Hen } from './critters';
import type { Firework } from './Firework';
import type { World } from './world';

export type Mode = 'hold' | 'throw' | 'insert' | 'place' | 'hang';
export interface Entry {
  id: string; name: string; mode: Mode; verb: string; hint: string;
  create?: (w: World) => Firework;
}

export const CATALOG: Entry[] = [
  { id: 'sparkler', name: '仙女棒', mode: 'hold', verb: '挥舞', hint: '按住鼠标点燃，晃一晃，可以在空中写字' },
  { id: 'snapper', name: '摔炮', mode: 'throw', verb: '投掷', hint: '对准地面点一下就扔；按久一点扔得更远' },
  { id: 'rocket', name: '窜天猴', mode: 'insert', verb: '插放', hint: '点一下雪地插上去，滚轮可以调角度', create: (w) => new Rocket(w) },
  { id: 'fountain', name: '银色喷泉', mode: 'place', verb: '摆放', hint: '点一下地面放下，多摆几个会互相点燃', create: (w) => new Fountain(w) },
  { id: 'crackers', name: '大地红', mode: 'hang', verb: '悬挂', hint: '点一下右边的竹竿，把鞭炮挂上去', create: (w) => new Firecrackers(w) },
  { id: 'cake', name: '组合礼花', mode: 'place', verb: '摆放', hint: '点一下地面放下，然后抬头看天', create: (w) => new Cake(w) },
  { id: 'bees', name: '小蜜蜂', mode: 'place', verb: '飞天', hint: '点一下地面放一把，转够了就一只接一只飞起来', create: (w) => new Bees(w) },
  { id: 'spinners', name: '地转蜜蜂', mode: 'place', verb: '地转', hint: '点一下地面放一把，会变着颜色满地乱窜', create: (w) => new GroundBees(w) },
  { id: 'hen', name: '母鸡下蛋', mode: 'place', verb: '摆放', hint: '点一下地面放下，盯着它的屁股看', create: (w) => new Hen(w) },
  { id: 'dog', name: '小狗拉屎', mode: 'place', verb: '摆放', hint: '点一下地面放下，等它慢慢使劲', create: (w) => new Dog(w) },
];
