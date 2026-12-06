const geminiGateway = require("./geminiGateway");

async function matchSessionsToTasks(sessions = [], tasks = []) {
  if (!sessions.length || !tasks.length) {
    return { assignments: [] };
  }

  const workBlock = {
    dominantCategory: sessions[0].category || "other",
    apps: [...new Set(sessions.map((s) => s.app).filter(Boolean))],
    totalDuration: sessions.reduce((acc, s) => acc + Number(s.duration || 0), 0),
    activities: sessions,
  };

  const proposals = await geminiGateway.proposeTaskMatchWithGemini(workBlock, tasks);

  if (!proposals.length) {
    return {
      assignments: sessions.map((s) => ({
        session_id: s.id,
        task_id: -1,
        confidence: 0,
        evidence: "No high-confidence match",
      })),
    };
  }

  const best = proposals[0];
  return {
    assignments: sessions.map((s) => ({
      session_id: s.id,
      task_id: best.taskId,
      confidence: Math.round(best.confidence * 100),
      evidence: best.evidence,
      model: best.model,
    })),
  };
}

module.exports = {
  matchSessionsToTasks,
  ...geminiGateway,
};
