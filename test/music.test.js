// Playlist links (www/music.js): what a pasted share text turns into, which app it opens, and which
// plan blocks get which kind of music. Run: node test/music.test.js
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const noop = () => {};
const state = {};
let n = 0;
const win = { LP: { esc: s => s, ACTIONS: {}, HOOKS: { nowExtra: [], timeline: [], settings: [], resume: [] }, TABS: {}, toMin: noop, st: () => state, uid: () => 'id' + (++n) } };
const ctx = vm.createContext({ window: win, document: { addEventListener: noop, readyState: 'loading', getElementById: () => null }, console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'www', 'music.js'), 'utf8'), ctx);
const M = win.LPMusic;

// pasted text
assert.strictEqual(M.parse('https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP?si=abc'), 'https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP?si=abc');
assert.strictEqual(M.parse('Listen to Gym Mix on Anghami https://play.anghami.com/playlist/123456.'), 'https://play.anghami.com/playlist/123456');
assert.strictEqual(M.parse('music.youtube.com/playlist?list=PL1'), 'https://music.youtube.com/playlist?list=PL1');
assert.strictEqual(M.parse('spotify:playlist:37i9dQZF1DX76Wlfdnj7AP'), 'spotify:playlist:37i9dQZF1DX76Wlfdnj7AP');
assert.strictEqual(M.parse('  '), '');
assert.strictEqual(M.parse('my gym songs'), null);
assert.strictEqual(M.parse('javascript:alert(1)'), null);

// which app
assert.strictEqual(M.service('https://music.youtube.com/playlist?list=PL1'), 'YouTube Music');
assert.strictEqual(M.service('https://www.youtube.com/watch?v=x'), 'YouTube');
assert.strictEqual(M.service('https://open.spotify.com/playlist/x'), 'Spotify');
assert.strictEqual(M.service('https://spotify.link/abc'), 'Spotify');
assert.strictEqual(M.service('https://play.anghami.com/playlist/1'), 'Anghami');
assert.strictEqual(M.service('https://anghami.app.link/xyz'), 'Anghami');
assert.strictEqual(M.service('https://music.apple.com/jo/playlist/x'), 'Apple Music');
assert.strictEqual(M.service('https://example.org/mix'), 'example.org');

// which blocks
const k = (title, cat, extra) => M.kindOf(Object.assign({ title, cat }, extra));
assert.strictEqual(k('Training', 'health'), 'workout');
assert.strictEqual(k('Walk or bike · 30–40 min', 'health'), 'workout');
assert.strictEqual(k('Exercise', 'health'), 'workout');
assert.strictEqual(k('Morning routine', 'health'), '');
assert.strictEqual(k('Commute', 'work'), 'commute');
assert.strictEqual(k('Work', 'work'), '');
assert.strictEqual(k('Courses & certifications', 'growth'), 'focus');
assert.strictEqual(k('Reading · 20 min', 'growth'), 'focus');
assert.strictEqual(k('Wind down · phone away', 'sleep'), 'calm');
assert.strictEqual(k('Meditation & breathing · 15 min', 'rest'), 'calm');
assert.strictEqual(k('Sleep', 'sleep'), '');
assert.strictEqual(k('Quran · 15 min', 'faith'), '');
assert.strictEqual(k('Dhuhr', 'faith', { prayer: true }), '');
assert.strictEqual(k('Free time', 'rest'), '');
assert.strictEqual(k('تمرين', 'health'), 'workout');

// pasted share text also gives the playlist a name
assert.strictEqual(M.nameFrom('Listen to Gym Mix on Anghami https://play.anghami.com/playlist/123456'), 'Gym Mix');
assert.strictEqual(M.nameFrom('https://open.spotify.com/playlist/x'), '');

// a song opens as a YouTube Music search
assert.strictEqual(M.ytm('Amr Diab  Tamally Maak'), 'https://music.youtube.com/search?q=Amr%20Diab%20Tamally%20Maak');

// one link per kind (older builds) becomes a list of playlists; later ones are kept
state.music = { links: { workout: 'https://open.spotify.com/playlist/a', focus: '' }, lists: { workout: [{ id: 'x', url: 'https://music.youtube.com/playlist?list=PL2', name: 'Run' }] } };
M.migrate();
assert.strictEqual(state.music.links, undefined);
assert.strictEqual(JSON.stringify(M.lists('workout').map(p => p.url)), JSON.stringify(['https://open.spotify.com/playlist/a', 'https://music.youtube.com/playlist?list=PL2']));
assert.strictEqual(M.link('workout'), 'https://open.spotify.com/playlist/a');
assert.strictEqual(M.lists('focus').length, 0);
assert.strictEqual(M.link('focus'), '');
M.migrate();      // running again does not add duplicates
assert.strictEqual(M.lists('workout').length, 2);

// Deezer chart replies
assert.strictEqual(JSON.stringify(M.songsOf([{ title: 'Song (Remix)', title_short: 'Song', artist: { name: 'Singer' } }, { title: '' }])), JSON.stringify([{ t: 'Song', a: 'Singer' }]));
assert.strictEqual(JSON.stringify(M.artistsOf([{ id: 27, name: 'Daft Punk' }, { id: 0, name: 'x' }])), JSON.stringify([{ id: 27, n: 'Daft Punk' }]));
console.log('music: all tests passed');
