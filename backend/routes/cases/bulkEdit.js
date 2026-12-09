import express from 'express';
import { DataTypes, Transaction } from 'sequelize';
import { priorities } from '../../config/enums.js';
import authMiddleware from '../../middleware/auth.js';
import editableMiddleware from '../../middleware/verifyEditable.js';
import defineCase from '../../models/cases.js';
import defineFolder from '../../models/folders.js';
import defineTag from '../../models/tags.js';
import defineCaseTag from '../../models/caseTags.js';

const isId = (id) => Number.isSafeInteger(id) && id > 0;
const isIdList = (ids) => Array.isArray(ids) && ids.every(isId);

export default function bulkEditRoute(sequelize) {
  const router = express.Router();
  const { verifySignedIn } = authMiddleware(sequelize);
  const { verifyProjectDeveloperFromFolderId } = editableMiddleware(sequelize);
  const Case = defineCase(sequelize, DataTypes);
  const Folder = defineFolder(sequelize, DataTypes);
  const Tag = defineTag(sequelize, DataTypes);
  const CaseTag = defineCaseTag(sequelize, DataTypes);

  router.patch('/bulk-edit', verifySignedIn, verifyProjectDeveloperFromFolderId, async (req, res) => {
    const folderId = Number(req.query.folderId);
    const { caseIds, priority, tagIds = [] } = req.body ?? {};
    if (
      !isId(folderId) ||
      !isIdList(caseIds) ||
      !caseIds.length ||
      !isIdList(tagIds) ||
      (priority !== undefined && (!Number.isInteger(priority) || priority < 0 || priority >= priorities.length)) ||
      (priority === undefined && !tagIds.length)
    ) {
      return res.status(400).json({ error: 'Invalid case IDs, priority or tag IDs' });
    }

    const ids = [...new Set(caseIds)];
    const tags = [...new Set(tagIds)];
    try {
      const error = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
        const where = { id: ids, folderId };
        const folder = await Folder.findByPk(folderId, { transaction });
        if (!folder || (await Case.count({ where, transaction })) !== ids.length) return 'CASES_CHANGED';

        if (tags.length) {
          const validTags = await Tag.count({ where: { id: tags, projectId: folder.projectId }, transaction });
          if (validTags !== tags.length) return 'TAGS_CHANGED';
          const links = await CaseTag.findAll({ where: { caseId: ids }, transaction });
          const currentTags = new Map(ids.map((id) => [id, new Set()]));
          for (const link of links) currentTags.get(link.caseId).add(link.tagId);

          const newLinks = [];
          for (const [caseId, assigned] of currentTags) {
            const missing = tags.filter((tagId) => !assigned.has(tagId));
            if (missing.length && assigned.size + missing.length > 5) return 'TAG_LIMIT';
            for (const tagId of missing) newLinks.push({ caseId, tagId });
          }
          if (newLinks.length) await CaseTag.bulkCreate(newLinks, { transaction });
        }

        if (priority !== undefined) await Case.update({ priority }, { where, transaction });
        return null;
      });

      if (error) return res.status(409).json({ error });
      return res.sendStatus(204);
    } catch (error) {
      console.error('Error updating selected cases:', error);
      return res.status(500).json({ error: 'Failed to update selected cases' });
    }
  });
  return router;
}
