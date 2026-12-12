import * as T from 'three/tsl';
import { atmosphere } from '../archipelago-light';

/**
 * 空气透视（米 → 雾化权重），场地里所有站在地上的东西共用这一条曲线：地面、草叶、近处树冠、
 * 远景 billboard。
 *
 * 以前远景 billboard 自己按 0.32 封顶，地面按 0.57 封顶（field-shading 的 `finish`），于是远树
 * 比它脚下的地面更饱和——天边那些冠读起来是"深色幽灵"贴在已经化开的雾里，而不是长在雾里。
 * 树的可辨认度应该先死于雾，alpha 只负责把最后的残影收干净。
 */
export function distanceHaze(range: ReturnType<typeof T.positionWorld.distance>) {
  return atmosphere.enabled
    ? T.smoothstep(200, 1550, range).mul(.57)
    : T.smoothstep(280, 1750, range).mul(.44);
}
