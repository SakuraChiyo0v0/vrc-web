import { useState } from 'react';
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
    <DecorationImage src={art.nameplate} className="profile-nameplate-image" />
  </span>;
}

export function DecorationImage({ src, className, lazy = true }) {
  const [failed, setFailed] = useState(null);
  if (!src || failed === src) return null;
  return <img className={`profile-decoration ${className}`} src={src} alt="" aria-hidden="true"
    decoding="async" loading={lazy ? 'lazy' : undefined} onError={() => setFailed(src)} />;
}
