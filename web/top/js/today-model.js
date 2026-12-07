// ホーム用の読み取りモデル。既存の端末データだけを参照し、同期・移行・書き込みは行わない。
var HubToday = (() => {
    const tokyoDateFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });

    function date(now = new Date()) {
        const parts = tokyoDateFormatter.formatToParts(now);
        const part = (type) => parts.find((value) => value.type === type).value;
        return `${part('year')}-${part('month')}-${part('day')}`;
    }
    function tasks(items, now = new Date()) {
        const today = date(now);
        return items
            .filter(
                (item) =>
                    item.kind === 'todo' && !item.done && item.dueDate && item.dueDate <= today
            )
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id))
            .slice(0, 3)
            .map((item) => ({ ...item, overdue: item.dueDate < today }));
    }
    function readTasks(storage, session, spaces, local, now = new Date()) {
        // 一覧が選択している保存先を参照し、旧共有選択の移行も発生させない。
        const space = spaces.selected(session.userId, 'lists', { readOnly: true });
        if (space?.denied) throw new Error('共有先を利用できません。');
        const scope = session.userId + (space ? ':space:' + space.id : '');
        const cached = local.read(storage, scope);
        return {
            available: !!cached,
            scope: space ? '共有：' + space.name : '個人用',
            items: cached ? tasks(local.view(cached).items, now) : [],
        };
    }
    function videoLink(value) {
        const url = new URL(value);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
            throw new Error('動画URLを確認してください。');
        const host = url.hostname.toLowerCase();
        let id;
        if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
        else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
            id =
                url.pathname === '/watch'
                    ? url.searchParams.get('v')
                    : /^\/(shorts|embed|live)\//.test(url.pathname)
                      ? url.pathname.split('/')[2]
                      : null;
        }
        if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('動画URLを確認してください。');
        return 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
    }
    function videos(state, pending = {}) {
        if (
            !state ||
            !Array.isArray(state.channels) ||
            !Array.isArray(state.videos) ||
            !pending ||
            typeof pending !== 'object' ||
            Array.isArray(pending)
        )
            throw new Error('RSSの保存内容を確認してください。');
        const channels = new Set(
            state.channels.map((channel) => {
                if (!channel || typeof channel.id !== 'string' || typeof channel.title !== 'string')
                    throw new Error('チャンネルの保存内容を確認してください。');
                return channel.id;
            })
        );
        const unique = new Map();
        for (const video of state.videos) {
            if (
                !video ||
                !['title', 'channelName', 'published', 'channelId', 'url'].every(
                    (key) => typeof video[key] === 'string'
                ) ||
                !channels.has(video.channelId)
            )
                throw new Error('動画の保存内容を確認してください。');
            const publishedAt = Date.parse(video.published);
            if (!Number.isFinite(publishedAt))
                throw new Error('動画の保存内容を確認してください。');
            const url = videoLink(video.url);
            if (pending[video.channelId]?.subscribed === false) continue;
            if (!unique.has(url)) unique.set(url, { video: { ...video, url }, publishedAt });
        }
        return [...unique.values()]
            .sort((a, b) => b.publishedAt - a.publishedAt || a.video.url.localeCompare(b.video.url))
            .slice(0, 3)
            .map(({ video }) => video);
    }
    function readYoutube(storage, session) {
        // RSS本体の起動処理は購読・既読の送信を伴うため呼ばず、同じユーザー別キャッシュを読む。
        const raw = storage.getItem('yt_rss_user:' + session.userId);
        return {
            available: raw !== null,
            items:
                raw === null
                    ? []
                    : videos(
                          JSON.parse(raw),
                          JSON.parse(
                              storage.getItem('yt_rss_pending_channels:' + session.userId) || '{}'
                          )
                      ),
        };
    }
    return { date, tasks, readTasks, videos, readYoutube };
})();
if (typeof module !== 'undefined') module.exports = HubToday;
