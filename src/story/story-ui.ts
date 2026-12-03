import {
  ACT_TITLES,
  ENDING_CARDS,
  FRAGMENTS,
  INTRO_CARDS,
  STORY_TITLE,
  UI_COPY,
  ENTRY_CTA,
} from './story-data';
import { getCollectionGroups, type StoryState } from './story-state';
import type { FrameProjection } from './story-math';

const STYLE_ID = 'story-ui-style';

const CSS = `
.story-root{position:absolute;inset:0;z-index:25;pointer-events:none;font-family:ui-sans-serif,system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  color:#f7efe2;-webkit-font-smoothing:antialiased;user-select:none;overflow:hidden}
.story-dim{position:absolute;inset:0;background:rgba(12,8,18,.48);opacity:0;pointer-events:none;transition:opacity .45s ease}
.story-dim--on{opacity:1;pointer-events:auto}
.story-entry{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;
  background:linear-gradient(180deg,rgba(16,12,24,.28) 0%,rgba(16,12,24,.56) 100%);pointer-events:auto}
.story-entry[hidden]{display:none}
.story-entry__title{margin:0;font-family:Georgia,"Songti SC","SimSun",serif;font-weight:500;font-size:clamp(34px,9vw,46px);
  letter-spacing:.18em;text-indent:.18em;color:#fff5e6;text-shadow:0 4px 20px rgba(10,6,18,.65)}
.story-entry__btn{min-width:132px;min-height:46px;padding:10px 28px;border:1px solid rgba(255,220,185,.45);border-radius:999px;
  background:rgba(24,18,34,.72);color:#ffebd6;font-size:15px;letter-spacing:.26em;text-indent:.26em;cursor:pointer;
  backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);transition:transform .16s ease,background .16s ease}
.story-entry__btn:active{transform:scale(.97);background:rgba(42,30,54,.86)}
.story-card-wrap{position:absolute;left:0;right:0;bottom:max(22px,env(safe-area-inset-bottom));padding:0 16px;display:flex;justify-content:center;pointer-events:none}
.story-card{width:100%;max-width:440px;background:rgba(22,17,30,.92);border:1px solid rgba(255,220,185,.28);border-radius:16px;
  padding:16px 18px 13px;box-sizing:border-box;box-shadow:0 16px 40px rgba(6,4,12,.55);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
  pointer-events:auto;cursor:pointer;animation:storyCardUp .32s ease both}
.story-card[hidden]{display:none}
.story-card__meta{display:flex;justify-content:flex-end;margin-bottom:8px}
.story-card__badge{font-size:11px;letter-spacing:.12em;color:rgba(255,225,192,.7);font-variant-numeric:tabular-nums}
.story-card__body{display:flex;gap:14px;align-items:center}
.story-card__thumb{width:76px;height:76px;flex:none;border-radius:10px;background:#ffffff;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)}
.story-card__thumb[hidden]{display:none}
.story-card__text{margin:0;font-size:15px;line-height:1.72;color:#fff6ea;letter-spacing:.02em;flex:1}
.story-card__hint{margin-top:10px;text-align:right;font-size:11px;letter-spacing:.12em;color:rgba(255,232,208,.48)}
.story-act-title{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  pointer-events:auto;cursor:pointer;animation:storyFade .4s ease both}
.story-act-title[hidden]{display:none}
.story-act-title__main{margin:0;font-family:Georgia,"Songti SC","SimSun",serif;font-size:clamp(24px,6vw,30px);letter-spacing:.2em;text-indent:.2em;
  color:#fff5e6;text-shadow:0 2px 16px rgba(8,5,16,.7)}
.story-act-title__sky{margin:0;font-size:12px;letter-spacing:.24em;text-indent:.24em;color:rgba(255,225,192,.72)}
.story-arrow{position:absolute;left:0;top:0;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none}
.story-arrow[hidden]{display:none}
.story-arrow__glyph{width:18px;height:18px;display:grid;place-items:center;color:#ffdfb3;filter:drop-shadow(0 1px 4px rgba(0,0,0,.75))}
.story-arrow__dist{font-size:11px;font-weight:600;letter-spacing:.04em;color:#fff3df;text-shadow:0 1px 3px rgba(0,0,0,.85);font-variant-numeric:tabular-nums}
.story-tap-ring{position:absolute;left:0;top:0;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;
  border:2px solid rgba(255,230,180,.92);box-shadow:0 0 14px rgba(255,210,130,.55);pointer-events:none;transition:opacity .15s ease}
.story-tap-ring--blocked{border-color:rgba(190,185,200,.35);box-shadow:none}
.story-tap-ring[hidden]{display:none}
.story-col-btn{position:absolute;top:max(14px,env(safe-area-inset-top));right:calc(max(14px,env(safe-area-inset-right)) + 64px);
  min-width:44px;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,205,160,.28);
  background:rgba(18,14,20,.54);color:#f7efe2;font-size:12px;letter-spacing:.06em;font-variant-numeric:tabular-nums;
  display:flex;align-items:center;justify-content:center;gap:6px;pointer-events:auto;cursor:pointer;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
.story-col-btn[hidden]{display:none}
.story-col-panel{position:absolute;inset:0;background:rgba(14,10,20,.92);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
  padding:max(20px,env(safe-area-inset-top)) 16px max(20px,env(safe-area-inset-bottom));box-sizing:border-box;
  display:flex;flex-direction:column;gap:14px;overflow-y:auto;pointer-events:auto}
.story-col-panel[hidden]{display:none}
.story-col-head{display:flex;align-items:center;justify-content:space-between}
.story-col-head h2{margin:0;font-size:18px;font-weight:500;letter-spacing:.14em;color:#fff3e2}
.story-col-close{min-width:44px;min-height:44px;border-radius:10px;border:1px solid rgba(255,205,160,.28);background:rgba(34,26,46,.7);
  color:#f7efe2;font-size:13px;padding:0 12px;cursor:pointer}
.story-col-group{display:flex;flex-direction:column;gap:8px}
.story-col-group__title{font-size:12px;letter-spacing:.14em;color:rgba(255,222,188,.76)}
.story-col-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
.story-col-cell{border:1px solid rgba(255,215,175,.18);border-radius:10px;background:rgba(30,24,42,.8);padding:7px 5px;
  display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;color:#f7efe2;cursor:pointer;min-height:84px;box-sizing:border-box}
.story-col-cell--locked{opacity:.52;cursor:default;background:rgba(20,16,28,.65)}
.story-col-cell__thumb{width:38px;height:38px;border-radius:7px;background:#ffffff}
.story-col-cell--locked .story-col-cell__thumb{background:rgba(255,255,255,.1)}
.story-col-cell__label{font-size:10px;line-height:1.3;letter-spacing:.02em;word-break:break-all}
.story-zoom{position:absolute;inset:0;background:rgba(12,9,18,.86);display:flex;align-items:center;justify-content:center;padding:20px;pointer-events:auto;cursor:pointer}
.story-zoom[hidden]{display:none}
@keyframes storyCardUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes storyFade{from{opacity:0}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.story-dim,.story-card,.story-act-title,.story-tap-ring{animation:none;transition:none}}
`;

export interface StoryUiCallbacks {
  onStartRun(): void;
  onAdvanceCard(): void;
  onToggleCollection(open?: boolean): void;
  onZoomFragment(id: string | null): void;
}

export interface StoryUiHandle {
  render(state: StoryState): void;
  updateHudTarget(projection: FrameProjection | null, distanceM: number, tapMode: 'auto' | 'tap' | 'none', wrappedByBirds: boolean): void;
  getFrameRect(): { width: number; height: number; left: number; top: number };
  dispose(): void;
}

function stopPointerPropagation(el: HTMLElement): void {
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'touchstart']) {
    el.addEventListener(type, (e) => e.stopPropagation());
  }
}

export function initStoryUi(callbacks: StoryUiCallbacks): StoryUiHandle {
  const doc = document;
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    doc.head.append(style);
  }

  const host = doc.getElementById('frame') ?? doc.getElementById('wrap') ?? doc.body;
  const root = doc.createElement('div');
  root.className = 'story-root';

  const dim = doc.createElement('div');
  dim.className = 'story-dim';
  dim.addEventListener('click', () => callbacks.onAdvanceCard());
  stopPointerPropagation(dim);

  // Entry overlay
  const entry = doc.createElement('div');
  entry.className = 'story-entry';
  const entryTitle = doc.createElement('h1');
  entryTitle.className = 'story-entry__title';
  entryTitle.textContent = STORY_TITLE;
  const entryBtn = doc.createElement('button');
  entryBtn.type = 'button';
  entryBtn.className = 'story-entry__btn';
  entryBtn.textContent = ENTRY_CTA;
  entryBtn.addEventListener('click', () => callbacks.onStartRun());
  entry.append(entryTitle, entryBtn);
  stopPointerPropagation(entry);

  // Card overlay
  const cardWrap = doc.createElement('div');
  cardWrap.className = 'story-card-wrap';
  const card = doc.createElement('div');
  card.className = 'story-card';
  card.hidden = true;
  const cardMeta = doc.createElement('div');
  cardMeta.className = 'story-card__meta';
  const cardBadge = doc.createElement('span');
  cardBadge.className = 'story-card__badge';
  cardMeta.append(cardBadge);
  const cardBody = doc.createElement('div');
  cardBody.className = 'story-card__body';
  const cardThumb = doc.createElement('div');
  cardThumb.className = 'story-card__thumb';
  cardThumb.setAttribute('aria-hidden', 'true');
  const cardText = doc.createElement('p');
  cardText.className = 'story-card__text';
  cardBody.append(cardThumb, cardText);
  const cardHint = doc.createElement('div');
  cardHint.className = 'story-card__hint';
  cardHint.textContent = UI_COPY.tapContinue;
  card.append(cardMeta, cardBody, cardHint);
  card.addEventListener('click', () => callbacks.onAdvanceCard());
  stopPointerPropagation(card);
  cardWrap.append(card);

  // Act title overlay
  const actTitle = doc.createElement('div');
  actTitle.className = 'story-act-title';
  actTitle.hidden = true;
  const actMain = doc.createElement('h2');
  actMain.className = 'story-act-title__main';
  const actSky = doc.createElement('p');
  actSky.className = 'story-act-title__sky';
  actTitle.append(actMain, actSky);
  actTitle.addEventListener('click', () => callbacks.onAdvanceCard());
  stopPointerPropagation(actTitle);

  // Edge arrow + distance
  const arrow = doc.createElement('div');
  arrow.className = 'story-arrow';
  arrow.hidden = true;
  const arrowGlyph = doc.createElement('div');
  arrowGlyph.className = 'story-arrow__glyph';
  arrowGlyph.textContent = '▲';
  const arrowDist = doc.createElement('div');
  arrowDist.className = 'story-arrow__dist';
  arrow.append(arrowGlyph, arrowDist);

  // Tap ring (<= 30m)
  const tapRing = doc.createElement('div');
  tapRing.className = 'story-tap-ring';
  tapRing.hidden = true;

  // Collection button
  const colBtn = doc.createElement('button');
  colBtn.type = 'button';
  colBtn.className = 'story-col-btn';
  colBtn.hidden = true;
  colBtn.addEventListener('click', () => callbacks.onToggleCollection());
  stopPointerPropagation(colBtn);

  // Collection overlay
  const colPanel = doc.createElement('div');
  colPanel.className = 'story-col-panel';
  colPanel.hidden = true;
  stopPointerPropagation(colPanel);

  // Zoom reread overlay inside collection
  const zoomWrap = doc.createElement('div');
  zoomWrap.className = 'story-zoom';
  zoomWrap.hidden = true;
  zoomWrap.addEventListener('click', () => callbacks.onZoomFragment(null));
  stopPointerPropagation(zoomWrap);

  root.append(dim, entry, cardWrap, actTitle, arrow, tapRing, colBtn, colPanel, zoomWrap);
  host.append(root);

  let lastSig = '';

  const rebuildCollectionPanel = (state: StoryState): void => {
    colPanel.replaceChildren();
    const head = doc.createElement('div');
    head.className = 'story-col-head';
    const h2 = doc.createElement('h2');
    h2.textContent = `${UI_COPY.collectionTitle} · ${state.collectedIds.length}/15`;
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'story-col-close';
    close.textContent = '返回飞行';
    close.addEventListener('click', () => callbacks.onToggleCollection(false));
    head.append(h2, close);
    colPanel.append(head);

    for (const group of getCollectionGroups(state)) {
      const wrap = doc.createElement('div');
      wrap.className = 'story-col-group';
      const title = doc.createElement('div');
      title.className = 'story-col-group__title';
      title.textContent = group.heading;
      const grid = doc.createElement('div');
      grid.className = 'story-col-grid';
      for (const item of group.items) {
        const cell = doc.createElement('button');
        cell.type = 'button';
        cell.className = item.collected ? 'story-col-cell' : 'story-col-cell story-col-cell--locked';
        const thumb = doc.createElement('div');
        thumb.className = 'story-col-cell__thumb';
        const label = doc.createElement('div');
        label.className = 'story-col-cell__label';
        label.textContent = item.collected ? item.def.shortTitle : UI_COPY.uncollected;
        cell.append(thumb, label);
        if (item.collected) {
          cell.addEventListener('click', () => callbacks.onZoomFragment(item.def.id));
        } else {
          cell.disabled = true;
        }
        grid.append(cell);
      }
      wrap.append(title, grid);
      colPanel.append(wrap);
    }
  };

  const rebuildZoomCard = (state: StoryState): void => {
    zoomWrap.replaceChildren();
    if (!state.zoomedFragmentId) {
      zoomWrap.hidden = true;
      return;
    }
    const def = FRAGMENTS.find((f) => f.id === state.zoomedFragmentId);
    if (!def) {
      zoomWrap.hidden = true;
      return;
    }
    const info = ACT_TITLES[def.act - 1]!;
    const zCard = doc.createElement('div');
    zCard.className = 'story-card';
    const meta = doc.createElement('div');
    meta.className = 'story-card__meta';
    const badge = doc.createElement('span');
    badge.className = 'story-card__badge';
    badge.textContent = `${info.title.replace('　', ' · ')} · ${def.shortTitle}`;
    meta.append(badge);
    const body = doc.createElement('div');
    body.className = 'story-card__body';
    const thumb = doc.createElement('div');
    thumb.className = 'story-card__thumb';
    const text = doc.createElement('p');
    text.className = 'story-card__text';
    text.textContent = def.text;
    body.append(thumb, text);
    const hint = doc.createElement('div');
    hint.className = 'story-card__hint';
    hint.textContent = UI_COPY.tapReturn;
    zCard.append(meta, body, hint);
    zoomWrap.append(zCard);
    zoomWrap.hidden = false;
  };

  return {
    render(state: StoryState): void {
      const sig = [
        state.phase,
        state.introIndex,
        state.endingIndex,
        state.actTitleAct,
        state.cardFragmentId ?? '',
        state.collectionOpen ? '1' : '0',
        state.zoomedFragmentId ?? '',
        state.collectedIds.length,
      ].join('|');
      if (sig === lastSig) return;
      lastSig = sig;

      entry.hidden = state.phase !== 'entry';
      const showCardPhase = state.phase === 'intro' || state.phase === 'card' || state.phase === 'ending';
      dim.className = showCardPhase || state.phase === 'act_title' ? 'story-dim story-dim--on' : 'story-dim';

      if (state.phase === 'intro') {
        card.hidden = false;
        cardMeta.hidden = true;
        cardThumb.hidden = true;
        cardText.textContent = INTRO_CARDS[state.introIndex] ?? '';
      } else if (state.phase === 'card') {
        const def = FRAGMENTS.find((f) => f.id === state.cardFragmentId);
        card.hidden = !def;
        if (def) {
          cardMeta.hidden = false;
          cardBadge.textContent = `第${['一', '二', '三'][def.act - 1]}幕 · ${state.cardActRank}/5`;
          cardThumb.hidden = false;
          cardText.textContent = def.text;
        }
      } else if (state.phase === 'ending') {
        card.hidden = false;
        cardMeta.hidden = true;
        cardThumb.hidden = true;
        cardText.textContent = ENDING_CARDS[state.endingIndex] ?? '';
      } else {
        card.hidden = true;
      }

      if (state.phase === 'act_title') {
        const info = ACT_TITLES[state.actTitleAct - 1]!;
        actMain.textContent = info.title;
        actSky.textContent = info.skyLabel;
        actTitle.hidden = false;
      } else {
        actTitle.hidden = true;
      }

      const canShowColBtn =
        !showCardPhase &&
        state.phase !== 'entry' &&
        state.phase !== 'act_title';
      colBtn.hidden = !canShowColBtn;
      colBtn.textContent = `${state.collectedIds.length}/15`;

      if (state.collectionOpen) {
        colPanel.hidden = false;
        rebuildCollectionPanel(state);
        rebuildZoomCard(state);
      } else {
        colPanel.hidden = true;
        zoomWrap.hidden = true;
      }

      if (state.phase !== 'playing' || state.collectionOpen) {
        arrow.hidden = true;
        tapRing.hidden = true;
      }
    },

    updateHudTarget(projection, distanceM, tapMode, wrappedByBirds): void {
      if (!projection) {
        arrow.hidden = true;
        tapRing.hidden = true;
        return;
      }
      if (projection.inFrame) {
        arrow.hidden = true;
        if (tapMode === 'tap' || (wrappedByBirds && distanceM <= 30)) {
          tapRing.hidden = false;
          tapRing.style.left = `${projection.screenX.toFixed(1)}px`;
          tapRing.style.top = `${projection.screenY.toFixed(1)}px`;
          tapRing.className = wrappedByBirds ? 'story-tap-ring story-tap-ring--blocked' : 'story-tap-ring';
        } else {
          tapRing.hidden = true;
        }
      } else {
        tapRing.hidden = true;
        arrow.hidden = false;
        arrow.style.left = `${projection.arrowX.toFixed(1)}px`;
        arrow.style.top = `${projection.arrowY.toFixed(1)}px`;
        arrowGlyph.style.transform = `rotate(${((projection.arrowAngleRad * 180) / Math.PI + 90).toFixed(1)}deg)`;
        const rounded = Math.max(10, Math.round(distanceM / 10) * 10);
        arrowDist.textContent = `${rounded}m`;
      }
    },

    getFrameRect(): { width: number; height: number; left: number; top: number } {
      const r = host.getBoundingClientRect();
      return { width: r.width || 360, height: r.height || 640, left: r.left, top: r.top };
    },

    dispose(): void {
      root.remove();
      const style = doc.getElementById(STYLE_ID);
      if (style) style.remove();
    },
  };
}
