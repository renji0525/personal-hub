// 家計簿とリストで、送信上限と再送時の組み立て方を揃える。
var HubSyncPacket = (() => {
    const MAX_OPERATIONS = 20;
    const BATCH_LENGTH = 16000;
    const SINGLE_OPERATION_LENGTH = 18000;

    function createFlight(local, prepare) {
        const candidates = prepare(local.base, local.pending.slice(0, MAX_OPERATIONS));
        const operationLengths = candidates.map((operation) => JSON.stringify(operation).length);
        // JSON配列の角括弧と要素間のカンマも、送信本文の文字数に含める。
        let length = 2 + Math.max(0, candidates.length - 1);
        for (const operationLength of operationLengths) length += operationLength;

        // 比較元は先頭から一度だけ求める。末尾を外しても残る操作の比較元は変わらない。
        let count = candidates.length;
        while (count > 1 && length > BATCH_LENGTH) {
            count--;
            length -= operationLengths[count] + 1;
        }
        // メモの本文とタイトルは編集前後の両方を送り、JSON化で最大6倍になる。
        const first = candidates[0];
        const isNote = first?.value?.kind === 'note' || first?.before?.kind === 'note';
        if (length > (isNote ? 63000 : SINGLE_OPERATION_LENGTH))
            throw new Error('同期データが大きすぎます。内容を確認してください。');

        return { id: crypto.randomUUID(), count, operations: candidates.slice(0, count) };
    }

    function packet(local, prepare) {
        const flight = local.flight || createFlight(local, prepare);
        return {
            local: { ...local, flight },
            request: {
                revision: local.base.revision,
                syncId: flight.id,
                // 操作本文を持たない旧キャッシュでも、送信開始時の範囲を再送する。
                operations: flight.operations || local.pending.slice(0, flight.count),
            },
        };
    }

    // 送信した範囲だけを確認済みにし、追加編集を新しい基準に重ねられることを確認する。
    function acknowledge(base, pending, sentCount, view, conflictCode) {
        const next = { ...base, pending: pending.slice(sentCount) };
        try {
            view(next);
        } catch (error) {
            error.code = conflictCode;
            throw error;
        }
        return next;
    }

    return { packet, acknowledge };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = HubSyncPacket;
