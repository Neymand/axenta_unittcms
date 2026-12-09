import express from 'express';
import { DataTypes, Transaction } from 'sequelize';
import defineCase from '../../models/cases.js';
import authMiddleware from '../../middleware/auth.js';
import editableMiddleware from '../../middleware/verifyEditable.js';

export default function (sequelize) {
  const router = express.Router();
  const { verifySignedIn } = authMiddleware(sequelize);
  const { verifyProjectDeveloperFromFolderId } = editableMiddleware(sequelize);
  const Case = defineCase(sequelize, DataTypes);

  router.put('/reorder', verifySignedIn, verifyProjectDeveloperFromFolderId, async (req, res) => {
    const folderId = Number(req.query.folderId);
    const { caseIds, previousCaseIds } = req.body;
    const validIds = (ids) =>
      Array.isArray(ids) &&
      ids.length > 0 &&
      ids.every((id) => Number.isSafeInteger(id) && id > 0) &&
      new Set(ids).size === ids.length;
    if (!Number.isSafeInteger(folderId) || folderId <= 0 || !validIds(caseIds) || !validIds(previousCaseIds)) {
      return res.status(400).json({ error: 'folderId and unique positive caseIds/previousCaseIds are required' });
    }

    try {
      const saved = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
        const current = await Case.findAll({
          where: { folderId },
          attributes: ['id'],
          order: [
            ['sortOrder', 'ASC'],
            ['id', 'ASC'],
          ],
          transaction,
        });
        const currentIds = current.map((item) => item.id);
        const members = new Set(currentIds);
        if (caseIds.length !== currentIds.length || caseIds.some((id) => !members.has(id))) {
          return false;
        }
        // Avoid silently overwriting another user's changes or a stale filtered list.
        if (previousCaseIds.length !== currentIds.length || previousCaseIds.some((id, i) => id !== currentIds[i])) {
          return false;
        }
        for (const [sortOrder, id] of caseIds.entries()) {
          await Case.update({ sortOrder }, { where: { id, folderId }, transaction, silent: true });
        }
        return true;
      });
      if (!saved) return res.status(409).json({ error: 'The folder contents or order changed. Refresh and retry.' });
      return res.json({ caseIds });
    } catch (error) {
      console.error('Error reordering cases:', error);
      return res.status(500).json({ error: 'Failed to save case order' });
    }
  });
  return router;
}
