import { useEffect, useRef, useState } from 'react';
import { BASE, imgUrl } from '../api.js';
import './profileDecorations.css';

const DEMO = `${BASE}demo-profile/`;
const demoAsset = /^demo-profile\/(portrait|frame|background|nameplate)\.svg$/;
const themes = {
  'demo-profile/portrait.svg': {
    background: `${DEMO}background.svg`,
    texture: `${DEMO}texture.svg`,
    effect: `${DEMO}effect.svg`,
    frame: `${DEMO}frame.svg`,
    nameplate: `${DEMO}nameplate.svg`,
  },
};

export function profileDecorations(profile) {
  const art = profile?.decorations;
  if (art) return { ...art, ...Object.fromEntries(['frame', 'nameplate', 'effect', 'banner', 'texture'].map(k => [k, imgUrl(art[k])])) };
  return Object.hasOwn(themes, profile?.icon_url) ? themes[profile.icon_url] : undefined;
}

export function profileAvatarUrl(url) {
  return demoAsset.test(url ?? '') ? `${BASE}${url}` : imgUrl(url);
}

export function NameplateArt({ art }) {
  const fill = art?.plateStart && art?.plateEnd ? `linear-gradient(90deg, ${art.plateStart}, ${art.plateEnd})` : undefined;
  if (!art?.nameplate && !fill) return null;
  return <span className="profile-nameplate" aria-hidden="true" style={{ backgroundImage: fill }}>
    <SpriteArt anim={art.nameplateAnim} src={art.nameplate} className="profile-nameplate-image" />
  </span>;
}

export function DecorationImage({ src, className, lazy = true }) {
  const [failed, setFailed] = useState(null);
  if (!src || failed === src) return null;
  return <img className={`profile-decoration ${className}`} src={src} alt="" aria-hidden="true"
    decoding="async" loading={lazy ? 'lazy' : undefined} onError={() => setFailed(src)} />;
}

const SPRITE_COLS = 12;   // VRChat 的装饰精灵图固定 12 列，行数 = ceil(帧数 / 12)

/** 逐帧播放精灵图（画布实现，兼容非方形帧）；无动画或用户要求减少动效时退回静态图 */
export function SpriteArt({ anim, src, className, lazy = true }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  const [reduce, setReduce] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const on = () => setReduce(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  // 只有确认是多帧精灵图（服务端标 sheet）才走画布动画；否则用静态图，避免切错格子露出底图
  const frames = anim?.sheet ? (anim.frames || 0) : 0;
  const url = anim?.sheet && anim?.url ? imgUrl(anim.url) : null;

  useEffect(() => {
    if (!url || frames < 2) return undefined;
    const canvas = ref.current;
    if (reduce || !canvas) return undefined;
    let raf = 0, visible = true, dead = false;
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    const cols = SPRITE_COLS;
    const rows = Math.ceil(frames / cols);
    const fps = Math.min(Math.max(Number(anim.fps) || 12, 1), 30);
    const start = performance.now();
    const draw = () => {
      if (dead) return;
      const cw = img.naturalWidth / cols, ch = img.naturalHeight / rows;
      // 帧不是正方形时，按短边居中缩放绘制到方画布，避免被 CSS 拉伸成矩形
      const side = Math.max(Math.round(cw), Math.round(ch));
      const ctx = canvas.getContext('2d');
      if (canvas.width !== side || canvas.height !== side) { canvas.width = side; canvas.height = side; }
      const i = Math.min(frames - 1, Math.floor(((performance.now() - start) / 1000) * fps) % frames);
      ctx.clearRect(0, 0, side, side);
      const scale = Math.min(side / cw, side / ch);
      const dw = cw * scale, dh = ch * scale;
      ctx.drawImage(img, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch, (side - dw) / 2, (side - dh) / 2, dw, dh);
      raf = requestAnimationFrame(draw);
    };
    const kick = () => { if (!raf && visible && !document.hidden) raf = requestAnimationFrame(draw); };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    img.decode?.().then(() => { setReady(true); kick(); }).catch(() => {});
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? kick() : stop(); });
    io.observe(canvas);
    const onHide = () => (document.hidden ? stop() : kick());
    document.addEventListener('visibilitychange', onHide);
    return () => { dead = true; stop(); io.disconnect(); document.removeEventListener('visibilitychange', onHide); };
  }, [url, frames, anim?.fps, reduce]);

  if (!url || frames < 2 || reduce) return src ? <DecorationImage src={src} className={className} lazy={lazy} /> : null;
  return <canvas ref={ref} aria-hidden="true" data-sprite={frames}
    className={`profile-decoration profile-sprite ${className}${ready ? '' : ' is-loading'}`} />;
}
