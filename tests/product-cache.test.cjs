const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const page = 'https://www.amazon.co.jp/dp/sample';
const image = 'https://m.media-amazon.com/images/sample.png';
function setup(storage = new Map()) {
    let now = 1000000000;
    const context = vm.createContext({
        Date: class extends Date { static now() { return now; } },
        location: { protocol: 'file:' }, navigator: {},
        localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    });
    for (const file of ['product-preview.js', 'product-cache.js'])
        vm.runInContext(fs.readFileSync('web/lists/js/' + file, 'utf8'), context);
    return { cache: vm.runInContext('ListProductCache', context), storage, advance: ms => now += ms };
}
test('商品画像URLは再読込でも再利用し、取得から7日経過すると再取得する', async () => {
    const first = setup(); let calls = 0;
    const load = async () => { calls++; return image; };
    assert.equal(await first.cache.resolve(page, load), image);
    const next = setup(first.storage);
    assert.equal(await next.cache.resolve(page, load), image);
    assert.equal(calls, 1);
    next.advance(7 * 86400000);
    await next.cache.resolve(page, load);
    assert.equal(calls, 2);
});
test('画像なしは5分で再取得し、画像エラーは保存候補から取り除く', async () => {
    const { cache, advance } = setup(); let calls = 0;
    const load = async () => { calls++; return ''; };
    await cache.resolve(page, load); await cache.resolve(page, load);
    assert.equal(calls, 1);
    advance(300000); await cache.resolve(page, load);
    assert.equal(calls, 2);
    advance(300000); await cache.resolve(page, async () => image);
    cache.forget(image);
    await cache.resolve(page, load);
    assert.equal(calls, 3);
});
test('破損した保存内容・容量不足でも商品画像の取得を継続する', async () => {
    const storage = new Map([['personal_hub_product_previews_v1', '{broken']]);
    storage.set = () => { throw new Error('quota'); };
    assert.equal(await setup(storage).cache.resolve(page, async () => image), image);
});
