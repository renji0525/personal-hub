// 「今日」は表示だけを行う。取得の失敗と表示世代を分離し、他カードや別ユーザーへ影響させない。
(() => {
    const section = document.getElementById('today');
    let generation = 0;
    let dateTimer;
    function element(tag, text, className) {
        const node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        if (className) node.className = className;
        return node;
    }
    async function card(kind, session, current) {
        const box = document.getElementById('today-' + kind);
        const status = box.querySelector('[role="status"]');
        const list = box.querySelector('ol');
        list.replaceChildren();
        status.textContent = '読み込み中…';
        box.dataset.state = 'loading';
        box.setAttribute('aria-busy', 'true');
        try {
            const result = await Promise.resolve().then(() =>
                kind === 'tasks'
                    ? HubToday.readTasks(localStorage, session, BudgetSpaces, ListsLocal)
                    : HubToday.readYoutube(localStorage, session)
            );
            if (current !== generation || HubAuth.read()?.token !== session.token) return;
            box.dataset.state = !result.available
                ? 'unavailable'
                : result.items.length
                  ? 'ready'
                  : 'empty';
            status.textContent = !result.available
                ? '保存済みデータがありません。一覧を開いて同期してください。'
                : result.items.length
                  ? ''
                  : kind === 'tasks'
                    ? '期限切れ・今日が期限のタスクはありません。'
                    : '保存済みの動画はありません。';
            if (kind === 'tasks') box.querySelector('.today-scope').textContent = result.scope;
            for (const item of result.items) {
                const row = element('li');
                const link = element('a', item.title, 'today-item-link');
                link.href =
                    kind === 'tasks'
                        ? box.querySelector('.today-more').getAttribute('href')
                        : item.url;
                if (kind === 'youtube') {
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                }
                row.append(link);
                if (kind === 'tasks') {
                    const detail = element('p', undefined, 'today-item-detail');
                    const badge = element(
                        'span',
                        item.overdue ? '期限切れ' : '今日が期限',
                        item.overdue ? 'today-overdue' : 'today-due'
                    );
                    const time = element('time', item.dueDate);
                    time.dateTime = item.dueDate;
                    detail.append(badge, time);
                    row.append(detail);
                } else row.append(element('p', item.channelName, 'today-item-detail'));
                list.append(row);
            }
        } catch {
            if (current !== generation || HubAuth.read()?.token !== session.token) return;
            box.dataset.state = 'error';
            status.textContent = '保存済みデータを読み込めませんでした。一覧で確認してください。';
        } finally {
            if (current === generation) box.setAttribute('aria-busy', 'false');
        }
    }
    function render() {
        clearTimeout(dateTimer);
        const current = ++generation;
        const session = HubAuth.read();
        section.hidden = !session;
        for (const list of section.querySelectorAll('ol')) list.replaceChildren();
        document.getElementById('today-tasks').querySelector('.today-scope').textContent = '';
        if (!session) return;
        const time = document.getElementById('today-date');
        time.textContent = HubToday.date();
        time.dateTime = time.textContent;
        // 開いたまま日本時間の翌日になっても、通信せず期限の分類だけを更新する。
        const nextDay = Date.parse(time.dateTime + 'T00:00:00+09:00') + 24 * 60 * 60 * 1000;
        dateTimer = setTimeout(render, Math.max(1, nextDay - Date.now()));
        // カードごとの失敗を独立させ、RSSの通信や既読変更は起こさない。
        void card('tasks', session, current);
        void card('youtube', session, current);
    }
    for (const event of ['pageshow', 'hub-auth-changed', 'storage', 'focus'])
        window.addEventListener(event, render);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) render();
    });
    render();
})();
