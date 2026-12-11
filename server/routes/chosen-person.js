// S5: opened from an email link with no login. The private link value is the only key (R8, N1, N7).

const express = require('express');
const store = require('../goal-store');

function createChosenPersonRouter({ database, clock }) {
  const router = express.Router();

  async function loadByLink(linkValue) {
    if (typeof linkValue !== 'string' || linkValue.length < 20) return null;
    const result = await database.query(
      `select p.id as "personId", p.name as "personName", p.status as "personStatus",
              l.name as "learnerName", l.time_zone as "timeZone", ${store.goalColumns}
       from chosen_person p
       join goal g on g.id = p.goal_id
       join learner l on l.id = g.learner_id
       where p.link_value = $1`,
      [linkValue],
    );
    const row = result.rows[0];
    if (!row) return null;
    const goal = await store.endGoalIfDeadlinePassed(database, row, row.timeZone, clock());
    return { ...row, status: goal.status };
  }

  // What S5 shows. N6: the learner's name, the goal and its deadline — nothing else.
  function describe(found) {
    // R13: a confirm link on an ended goal is refused. A replaced person's link finds nothing.
    if (!found || found.status === 'ended' || found.status === 'completed') return { state: 'inactive' };
    const states = { pending: 'request', confirmed: 'confirmed', stopped: 'stopped' };
    return {
      state: states[found.personStatus],
      learnerName: found.learnerName,
      goalTarget: found.target,
      deadline: found.deadline,
    };
  }

  router.get('/chosen-person/:linkValue', async (request, response) => {
    response.json(describe(await loadByLink(request.params.linkValue)));
  });

  // A17: confirming starts the goal at this moment — the plan and the 48-hour clock both.
  router.post('/chosen-person/:linkValue/confirm', async (request, response) => {
    const found = await loadByLink(request.params.linkValue);
    const answer = describe(found);
    if (answer.state !== 'request') {
      response.json(answer);
      return;
    }
    const now = clock();
    await database.transaction(async (transaction) => {
      await transaction.query(`update chosen_person set status = 'confirmed' where id = $1 and status = 'pending'`, [found.personId]);
      // A replacement confirming on a goal that already started leaves the start time alone.
      await transaction.query(
        `update goal set status = 'active', start_time = $1 where id = $2 and status = 'waiting'`,
        [now, found.id],
      );
    });
    response.json({ ...answer, state: 'confirmed' });
  });

  // N7: after stopping, this person gets nothing more about the goal, and the learner sees it.
  router.post('/chosen-person/:linkValue/stop', async (request, response) => {
    const found = await loadByLink(request.params.linkValue);
    const answer = describe(found);
    if (answer.state === 'inactive' || answer.state === 'stopped') {
      response.json(answer);
      return;
    }
    await database.query(`update chosen_person set status = 'stopped' where id = $1`, [found.personId]);
    response.json({ ...answer, state: 'stopped' });
  });

  return router;
}

module.exports = { createChosenPersonRouter };
