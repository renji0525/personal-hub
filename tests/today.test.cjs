const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const today = require('../web/top/js/today-model.js');
global.ListsModel = require('../web/lists/js/model.js');
const local = require('../web/lists/js/store.js');
const now = new Date('2026-12-07T15:00:00Z');
const item = (id, dueDate, done = false, kind = 'todo') => ({
    id, title: id, dueDate, done, kind, note: '', url: '',
});
const video = (id, published) => ({ id, channelId: 'channel', channelName: 'チャンネル',
    title: id, published, url: 'https://www.youtube.com/watch?v=' + id });
const state = videos => ({ channels: [{id: 'channel', title: 'チャンネル'}], videos });
test('日本時間の日付境界で期限切れ・今日・完了・未設定・未来を分類する', () => {
    assert.equal(today.date(new Date('2026-12-07T14:59:59Z')), '2026-12-07');
    assert.equal(today.date(now), '2026-12-08');
    const source = [item('due_today', '2026-12-08'), item('overdue1', '2026-12-06'),
        item('finished', '2026-12-06', true), item('no_date1', ''),
        item('future01', '2026-12-09'), item('wish0001', '2026-12-07', false, 'wish')];
    const before = JSON.stringify(source);
    const result = today.tasks(source, now);
    assert.deepEqual(result.map(value => [value.id, value.overdue]), [['overdue1', true], ['due_today', false]]);
    assert.equal(JSON.stringify(source), before);
});
test('期限切れを先に期限順で最大3件、同日も安定して並べる', () => {
    const values = [item('today002', '2026-12-08'), item('overdue3', '2026-12-07'),
        item('overdue2', '2026-12-06'), item('today001', '2026-12-08')];
    assert.deepEqual(today.tasks(values, now).map(value => value.id), ['overdue2', 'overdue3', 'today001']);
    assert.deepEqual(today.tasks([], now), []);
});
test('タスクは一覧で選択中の共有先と未同期の完了取消を読み、保存や選択の移行を行わない', () => {
    const storage = new Map();
    const context = vm.createContext({ window: {},
        localStorage: { getItem: key => storage.get(key) ?? null,
            setItem() { throw new Error('読み取り時に保存しない'); } } });
    storage.set('personal_hub_budget_space:alice', JSON.stringify({id:'family_space1',name:'家族'}));
    vm.runInContext(fs.readFileSync('web/shared/js/budget-spaces.js', 'utf8'), context);
    const spaces = context.window.BudgetSpaces;
    let cached = local.create({ revision: 1, items: [item('finished', '2026-12-08', true)] });
    cached = local.edit(cached, {type:'itemDone', id:'finished', done:false});
    storage.set(local.key('alice:space:family_space1'), JSON.stringify(cached));
    const before = [...storage];
    const reader = { getItem: key => storage.get(key) ?? null };
    const result = today.readTasks(reader, {userId:'alice'}, spaces, local, now);
    assert.equal(result.scope, '共有：家族');
    assert.equal(result.items[0].id, 'finished');
    assert.deepEqual([...storage], before);
    assert.equal(today.readTasks(reader, {userId:'bob'}, spaces, local, now).available, false);
    storage.set('personal_hub_budget_space:alice:lists', JSON.stringify({id:'family_space1',name:'家族',denied:true}));
    assert.throws(() => today.readTasks(reader, {userId:'alice'}, spaces, local, now));
});
test('RSSは公開日時降順で最大3件、重複と購読解除を反映し安全な動画リンクを返す', () => {
    const values = [video('old', '2026-12-01'), video('newest', '2026-12-08'),
        video('middle', '2026-12-07'), video('other', '2026-12-06'), video('newest', '2026-12-08')];
    const before = JSON.stringify(values);
    assert.deepEqual(today.videos(state(values)).map(value => value.id), ['newest', 'middle', 'other']);
    assert.deepEqual(today.videos(state(values), {channel:{subscribed:false}}), []);
    assert.equal(JSON.stringify(values), before);
    assert.deepEqual(today.videos(state([])), []);
    assert.throws(() => today.videos(state([{...values[0], url:'javascript:alert(1)'}])));
    assert.throws(() => today.videos(state([{...values[0], published:'invalid'}])));
});
test('RSSのユーザー別キャッシュだけを読み、未取得・0件・破損を区別する', () => {
    const saved = new Map([['yt_rss_user:alice', JSON.stringify(state([]))]]);
    const reader = { getItem: key => saved.get(key) ?? null };
    assert.deepEqual(today.readYoutube(reader, {userId:'alice'}), {available:true, items:[]});
    assert.deepEqual(today.readYoutube(reader, {userId:'bob'}), {available:false, items:[]});
    saved.set('yt_rss_user:alice', '{broken');
    assert.throws(() => today.readYoutube(reader, {userId:'alice'}));
});
