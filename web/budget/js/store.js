// 端末ストア：baseは同期済み基準、pendingは未確認操作、flightは再送用に固定した送信内容。
// 未同期操作と同期元をユーザー別に保持し、再送でも同じ送信IDを使う
var BudgetLocal = (() => {
    const merge =
        typeof HubMerge !== 'undefined' ? HubMerge : require('../../shared/js/sync-merge.js');
    const syncPacket =
        typeof HubSyncPacket !== 'undefined'
            ? HubSyncPacket
            : require('../../shared/js/sync-packet.js');
    const views = new WeakMap();
    const key = (userId) => 'personal_hub_budget_v1:' + userId;
    const create = (state) => ({
        version: 1,
        base: {
            revision: state.revision,
            categories: state.categories,
            entries: state.entries,
            products: state.products || [],
        },
        pending: [],
        flight: null,
    });
    function view(local) {
        if (!views.has(local))
            views.set(local, {
                ...local.pending.reduce((state, op) => BudgetModel.apply(state, op), local.base),
                revision: local.base.revision,
            });
        return views.get(local);
    }
    function read(storage, userId) {
        const raw = storage.getItem(key(userId));
        if (raw === null) return null;
        const local = JSON.parse(raw);
        if (
            local.version !== 1 ||
            !Number.isSafeInteger(local.base?.revision) ||
            !Array.isArray(local.pending)
        )
            throw new Error('端末データを確認してください。自動上書きは行いません。');
        // 旧キャッシュの送信済み本文は固定し、未送信分に比較元を補う
        if (local.flight && !local.flight.operations)
            local.flight.operations = local.pending.slice(0, local.flight.count);
        local.pending = merge.prepare(local.base, local.pending, BudgetModel.apply);
        view(local);
        return local;
    }
    function write(storage, userId, local) {
        const raw = JSON.stringify(local);
        storage.setItem(key(userId), raw);
        return raw;
    }
    // 比較元を付けて操作を検証し、未送信部分の連続した同一項目の編集をまとめる。
    function edit(local, operation) {
        operation = {
            ...operation,
            before: merge.target(view(local), operation),
        };
        const nextView = BudgetModel.apply(view(local), operation);
        if (
            !operation.entry &&
            JSON.stringify(operation.before) === JSON.stringify(merge.target(nextView, operation))
        )
            return local;
        const pending = [...local.pending];
        const previous = pending.at(-1);
        // 送信済み部分は固定し、隣接する同じ記録の保存だけを最終値へまとめる
        const editable = pending.length > (local.flight?.count || 0);
        if (
            editable &&
            previous?.type === operation.type &&
            operation.type.endsWith('Save') &&
            previous.value.id === operation.value.id
        )
            pending[pending.length - 1] = {
                ...operation,
                ...(Object.prototype.hasOwnProperty.call(previous, 'before')
                    ? {
                          before: previous.before,
                      }
                    : {}),
            };
        else pending.push(operation);
        const next = {
            ...local,
            pending,
        };
        views.set(next, {
            ...nextView,
            revision: local.base.revision,
        });
        return next;
    }
    // 画面・競合処理には完全な操作を残し、送信する金額だけの編集を小さくする。
    function compactAmount(operation) {
        const { type, before, value } = operation;
        if (
            !['entrySave', 'entryDetailsSave', 'entryRecordSave'].includes(type) ||
            !before ||
            before.amount === value.amount ||
            Object.keys(before).length !== Object.keys(value).length
        )
            return operation;

        // 保存済み明細とフォームではキーの並びが異なる。省略・空欄への変更も区別する。
        for (const key of Object.keys(before)) {
            if (
                key !== 'amount' &&
                (!Object.hasOwn(value, key) ||
                    JSON.stringify(before[key]) !== JSON.stringify(value[key]))
            )
                return operation;
        }
        return { type: 'entryAmount', before, amount: value.amount };
    }
    // 送信単位を固定する。同じIDと本文を保持し、応答喪失後の重複適用を防ぐ。
    function packet(local) {
        const packet = syncPacket.packet(local, (base, operations) =>
            merge.prepare(base, operations, BudgetModel.apply).map(compactAmount)
        );
        views.set(packet.local, view(local));
        return packet;
    }
    // 送信した件数だけを確認済みにし、送信中に増えた操作はpendingへ残す。
    function ack(local, result, count) {
        return syncPacket.acknowledge(
            create(result),
            local.pending,
            count,
            view,
            'BUDGET_CONFLICT'
        );
    }
    return {
        key,
        create,
        view,
        read,
        write,
        edit,
        packet,
        ack,
    };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = BudgetLocal;
