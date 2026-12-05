// リストページの許可済み商品画像だけを保存する。HTML・API・他ページは介入しない。
importScripts('js/product-preview.js');
const IMAGES = 'personal-hub-product-images-v1';
const DATES = 'personal-hub-product-image-dates-v1';
const TTL = 7 * 24 * 60 * 60 * 1000;
const LIMIT = 20;
let queue = Promise.resolve();
function exclusive(task) {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
}
async function remove(url, images, dates) {
    await images.delete(url);
    await dates.delete(url);
}
async function cleanup(images, dates) {
    const entries = [];
    for (const request of await images.keys()) {
        const stamp = await dates.match(request);
        const savedAt = stamp ? Number(await stamp.text()) : 0;
        if (!savedAt || savedAt > Date.now() || Date.now() - savedAt >= TTL) {
            await remove(request, images, dates);
        } else entries.push({ request, savedAt });
    }
    entries.sort((a, b) => b.savedAt - a.savedAt);
    for (const entry of entries.slice(LIMIT)) await remove(entry.request, images, dates);
    for (const request of await dates.keys()) {
        if (!(await images.match(request))) await dates.delete(request);
    }
}
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('message', (event) => {
    if (!['product-image-cleanup', 'product-image-delete'].includes(event.data?.type)) return;
    event.waitUntil(
        exclusive(async () => {
            const images = await caches.open(IMAGES),
                dates = await caches.open(DATES);
            if (
                event.data.type === 'product-image-delete' &&
                ListProductPreview.imageUrl(event.data.url)
            ) {
                await remove(event.data.url, images, dates);
            }
            await cleanup(images, dates);
        })
    );
});
self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (
        request.method !== 'GET' ||
        request.destination !== 'image' ||
        !ListProductPreview.imageUrl(request.url)
    )
        return;
    event.respondWith(
        (async () => {
            let images, dates;
            try {
                images = await caches.open(IMAGES);
                dates = await caches.open(DATES);
                const cached = await exclusive(async () => {
                    await cleanup(images, dates);
                    return images.match(request.url);
                });
                if (cached) return cached;
            } catch {
                /* キャッシュの利用不可や容量不足でも画像は取得する */
            }
            // ネットワーク待ちは排他処理の外に置き、複数の商品画像を並列に取得する。
            const response = await fetch(
                new Request(request, { credentials: 'omit', cache: 'reload' })
            );
            // 外部画像はopaque応答も保存し、表示エラー時には画面側から削除する。
            if (images && dates && (response.ok || response.type === 'opaque')) {
                await exclusive(async () => {
                    try {
                        await images.put(request.url, response.clone());
                        await dates.put(request.url, new Response(String(Date.now())));
                        await cleanup(images, dates);
                    } catch {
                        try {
                            await remove(request.url, images, dates);
                        } catch {
                            /* 保存制限時 */
                        }
                    }
                });
            }
            return response;
        })()
    );
});
