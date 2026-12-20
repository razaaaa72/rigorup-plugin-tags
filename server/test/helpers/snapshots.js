/** Supply the batch tree endpoint in older fake APIs. */
export function withSnapshotApi(ctx) {
    const api = ctx.api;
    if (api.getTrees) return ctx;
    const saved = new Map();
    if (api.importQuestions) {
        const original = api.importQuestions.bind(api);
        api.importQuestions = async (request) => {
            const result = await original(request);
            if (result.ok) for (const [i, item] of result.saved.entries()) {
                const row = request.questions[item.index ?? i];
                if (row) saved.set(item.id, { ...structuredClone(row), id: item.id, type: row.question_type });
            }
            return result;
        };
    }
    if (api.saveTree) {
        const original = api.saveTree.bind(api);
        api.saveTree = async (request) => {
            const result = await original(request);
            if (result.ok && result.id) saved.set(result.id, { ...structuredClone(request.tree), id: result.id });
            return result;
        };
    }
    api.getTrees = async (ids) => (await Promise.all(ids.map(async (id) =>
        (api.getQuestion ? await api.getQuestion(id) : null) ?? saved.get(id)))).filter(Boolean);
    return ctx;
}
