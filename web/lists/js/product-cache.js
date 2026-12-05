// 商品プレビューのURLを期限付きで保持し、画像専用ワーカーを準備する。
const ListProductCache = (() => {
    const KEY = 'personal_hub_product_previews_v1';
    const TTL = 7 * 24 * 60 * 60 * 1000;
    function read() {
        try {
            const values = JSON.parse(localStorage.getItem(KEY) || '{}');
            return Object.fromEntries(
                Object.entries(values).filter(
                    ([url, entry]) =>
                        ListProductPreview.pageUrl(url) &&
                        entry &&
                        Number.isFinite(entry.expiresAt) &&
                        entry.expiresAt > Date.now() &&
                        (entry.image === '' || ListProductPreview.imageUrl(entry.image))
                )
            );
        } catch {
            return {};
        }
    }
    function write(values) {
        try {
            localStorage.setItem(
                KEY,
                JSON.stringify(
                    Object.fromEntries(
                        Object.entries(values)
                            .sort((a, b) => b[1].expiresAt - a[1].expiresAt)
                            .slice(0, 100)
                    )
                )
            );
        } catch {
            /* 保存できなくてもリンクと画像の表示は続ける */
        }
    }
    write(read());
    const ready = (async () => {
        if (!['https:', 'http:'].includes(location.protocol) || !navigator.serviceWorker) return;
        try {
            const registration = navigator.serviceWorker.register('product-image-worker.js', {
                updateViaCache: 'none',
            });
            // 既に制御されている場合は、更新確認の通信を画像表示から切り離す。
            registration.catch(() => {});
            if (!navigator.serviceWorker.controller) {
                await new Promise((resolve) => {
                    const done = () => {
                        navigator.serviceWorker.removeEventListener('controllerchange', done);
                        clearTimeout(timer);
                        resolve();
                    };
                    const timer = setTimeout(done, 2000);
                    navigator.serviceWorker.addEventListener('controllerchange', done);
                    registration.catch(done);
                    if (navigator.serviceWorker.controller) done();
                });
            }
            navigator.serviceWorker.controller?.postMessage({ type: 'product-image-cleanup' });
        } catch {
            /* file表示や保存制限時は通常の画像取得に戻す */
        }
    })();
    return {
        ready,
        async resolve(url, load) {
            const values = read();
            if (values[url]) return values[url].image;
            const image = ListProductPreview.imageUrl(await load());
            // 画像がない商品は短時間だけ保持し、後からの画像追加を妨げない。
            const latest = read();
            latest[url] = { image, expiresAt: Date.now() + (image ? TTL : 5 * 60 * 1000) };
            write(latest);
            return image;
        },
        forget(image) {
            const values = read();
            for (const [url, entry] of Object.entries(values)) {
                if (entry.image === image) delete values[url];
            }
            write(values);
            navigator.serviceWorker?.controller?.postMessage({
                type: 'product-image-delete',
                url: image,
            });
        },
    };
})();
