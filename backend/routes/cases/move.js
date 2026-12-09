import express from 'express';
import { DataTypes, Transaction } from 'sequelize';
import defineCase from '../../models/cases.js';
import defineFolder from '../../models/folders.js';
import authMiddleware from '../../middleware/auth.js';
import editableMiddleware from '../../middleware/verifyEditable.js';

export default function (sequelize) {
  const router = express.Router();
  const { verifySignedIn } = authMiddleware(sequelize);
  const { verifyProjectDeveloperFromProjectId } = editableMiddleware(sequelize);
  const Case = defineCase(sequelize, DataTypes);
  const Folder = defineFolder(sequelize, DataTypes);

  router.put('/move', verifySignedIn, verifyProjectDeveloperFromProjectId, async (req, res) => {
    const { caseIds } = req.body;
    const targetFolderId = Number(req.body.targetFolderId);

    if (
      !Array.isArray(caseIds) ||
      caseIds.length === 0 ||
      !caseIds.every((id) => Number.isSafeInteger(id) && id > 0) ||
      new Set(caseIds).size !== caseIds.length ||
      !Number.isSafeInteger(targetFolderId) ||
      targetFolderId <= 0
    ) {
      return res.status(400).json({ error: 'caseIds(array) and targetFolderId are required' });
    }

    try {
      const result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
        const cases = await Case.findAll({
          where: { id: caseIds },
          order: [
            ['sortOrder', 'ASC'],
            ['id', 'ASC'],
          ],
          transaction,
        });
        if (cases.length !== caseIds.length) return 404;
        const folderIds = [...new Set([targetFolderId, ...cases.map((item) => item.folderId)])];
        const folders = await Folder.findAll({ where: { id: folderIds }, transaction });
        if (folders.length !== folderIds.length) return 404;
        if (folders.some((folder) => folder.projectId !== Number(req.query.projectId))) return 403;
        const last = await Case.max('sortOrder', { where: { folderId: targetFolderId }, transaction });
        let next = (Number.isFinite(last) ? last : -1) + 1;
        for (const testCase of cases) {
          if (testCase.folderId === targetFolderId) continue;
          await Case.update(
            { folderId: targetFolderId, sortOrder: next++ },
            { where: { id: testCase.id }, transaction }
          );
        }
        return 200;
      });
      if (result !== 200)
        return res.status(result).json({ error: result === 403 ? 'Forbidden' : 'Cases or folder not found' });

      res.status(200).json({ message: 'Cases moved successfully', movedCaseIds: caseIds, targetFolderId });
    } catch (error) {
      console.error('Error moving cases:', error);
      res.status(500).send('Internal Server Error');
    }
  });

  return router;
}
