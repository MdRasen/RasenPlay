// Built-in profile pictures. The server stores an id from this list, and the client draws it.
// Keep the ids in step with AVATARS in server/src/validate.ts.
const AVATARS = [
  { id: 'default', label: 'Sapphire', a: '#1d4ed8', b: '#0ea5e9' },
  { id: 'aurora', label: 'Aurora', a: '#7c3aed', b: '#22d3ee' },
  { id: 'comet', label: 'Comet', a: '#f97316', b: '#facc15' },
  { id: 'ember', label: 'Ember', a: '#b91c1c', b: '#fb7185' },
  { id: 'forest', label: 'Forest', a: '#166534', b: '#4ade80' },
  { id: 'lagoon', label: 'Lagoon', a: '#0f766e', b: '#67e8f9' },
  { id: 'mango', label: 'Mango', a: '#c2410c', b: '#fbbf24' },
  { id: 'orchid', label: 'Orchid', a: '#9d174d', b: '#f0abfc' },
  { id: 'slate', label: 'Slate', a: '#334155', b: '#94a3b8' },
  { id: 'solar', label: 'Solar', a: '#a16207', b: '#fde047' },
  { id: 'tide', label: 'Tide', a: '#1e3a8a', b: '#38bdf8' },
  { id: 'violet', label: 'Violet', a: '#5b21b6', b: '#c4b5fd' },
];

const avatarDef = id => AVATARS.find(a => a.id === id) ?? AVATARS[0];

function avatarMarkup(id, name = '', size = 'big') {
  const def = avatarDef(id);
  const initial = String(name || '?').trim()[0]?.toUpperCase() ?? '?';
  return `<span class="avatar ${size}" style="--av-a:${def.a};--av-b:${def.b}" aria-hidden="true">${esc(initial)}</span>`;
}

function avatarGallery(current) {
  return `<div class="avatar-gallery" role="radiogroup" aria-label="Profile picture">${AVATARS.map(a => `
    <label class="avatar-choice${a.id === current ? ' on' : ''}" title="${esc(a.label)}">
      <input type="radio" name="avatar" value="${esc(a.id)}"${a.id === current ? ' checked' : ''}>
      ${avatarMarkup(a.id, a.label, 'medium')}
      <span>${esc(a.label)}</span>
    </label>`).join('')}</div>`;
}
