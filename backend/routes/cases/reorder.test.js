import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { Sequelize, DataTypes } from 'sequelize';
import defineCase from '../../models/cases.js';
import defineFolder from '../../models/folders.js';
import defineProject from '../../models/projects.js';
import defineUser from '../../models/users.js';
import defineMember from '../../models/members.js';
import { defaultDangerKey } from '../users/authSettings.js';
import { up, down } from '../../migrations/20261209000000-add-case-sort-order.js';
import reorderRoute from './reorder.js';
import moveRoute from './move.js';

const caseData = (title, folderId = 1) => ({
  title,
  folderId,
  state: 0,
  priority: 2,
  type: 0,
  automationStatus: 0,
  template: 0,
});
const withoutOrder = (row) => {
  const copy = { ...row };
  delete copy.sortOrder;
  return copy;
};

describe('persisted case order', () => {
  let sequelize, Case, app, reorderModel;
  const auth = (id = 1) => `Bearer ${jwt.sign({ userId: id }, process.env.SECRET_KEY || defaultDangerKey)}`;
  const order = async (folderId = 1) =>
    (
      await Case.findAll({
        where: { folderId },
        order: [
          ['sortOrder', 'ASC'],
          ['id', 'ASC'],
        ],
      })
    ).map((row) => row.id);
  const reorder = (caseIds, previousCaseIds = [1, 2, 3], userId = 1) =>
    request(app).put('/cases/reorder?folderId=1').set('Authorization', auth(userId)).send({ caseIds, previousCaseIds });

  beforeEach(async () => {
    sequelize = new Sequelize('sqlite::memory:', { logging: false });
    const User = defineUser(sequelize, DataTypes);
    const Project = defineProject(sequelize, DataTypes);
    const Folder = defineFolder(sequelize, DataTypes);
    const Member = defineMember(sequelize, DataTypes);
    Case = defineCase(sequelize, DataTypes);
    Project.belongsTo(User, { foreignKey: 'userId' });
    Folder.belongsTo(Project, { foreignKey: 'projectId' });
    Folder.belongsTo(Folder, { as: 'parent', foreignKey: 'parentFolderId' });
    Case.belongsTo(Folder, { foreignKey: 'folderId' });
    // Production migrations use plural table names; legacy model references are singular.
    for (const [model, field, target] of [
      [Project, 'userId', User],
      [Folder, 'projectId', Project],
      [Folder, 'parentFolderId', Folder],
      [Case, 'folderId', Folder],
    ]) {
      model.rawAttributes[field].references.model = target.getTableName();
      model.refreshAttributes();
    }
    await sequelize.sync({ force: true });
    await User.bulkCreate(
      [1, 2, 3, 4].map((id) => ({
        id,
        email: `${id}@example.test`,
        password: 'unused',
        username: `User ${id}`,
        role: 1,
      }))
    );
    await Project.bulkCreate([
      { id: 1, name: 'Project', userId: 1, isPublic: false },
      { id: 2, name: 'Other project', userId: 4, isPublic: false },
    ]);
    await Folder.bulkCreate([
      { id: 1, name: 'Source', projectId: 1 },
      { id: 2, name: 'Target', projectId: 1 },
      { id: 3, name: 'Private', projectId: 2 },
    ]);
    await Member.bulkCreate([
      { projectId: 1, userId: 2, role: 2 },
      { projectId: 1, userId: 3, role: 1 },
    ]);
    await Case.bulkCreate([caseData('One'), caseData('Two'), caseData('Three')]);
    app = express();
    app.use(express.json());
    app.use('/cases', reorderRoute(sequelize));
    reorderModel = sequelize.models.Case;
    app.use('/cases', moveRoute(sequelize));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await sequelize.close();
  });

  it('saves the full order without editing test content, IDs or timestamps', async () => {
    const original = (await Case.findAll({ order: [['id', 'ASC']] })).map((item) => item.toJSON());
    expect((await reorder([3, 1, 2])).status).toBe(200);
    expect(await order()).toEqual([3, 1, 2]);
    const updated = (await Case.findAll({ order: [['id', 'ASC']] })).map((item) => item.toJSON());
    expect(updated.map(withoutOrder)).toEqual(original.map(withoutOrder));
    expect((await reorder([2, 3, 1], [3, 1, 2], 3)).status).toBe(200);
    expect(await order()).toEqual([2, 3, 1]);
  });
  it('requires authentication and developer access', async () => {
    expect(
      (
        await request(app)
          .put('/cases/reorder?folderId=1')
          .send({ caseIds: [3, 1, 2], previousCaseIds: [1, 2, 3] })
      ).status
    ).toBe(401);
    expect((await reorder([3, 1, 2], [1, 2, 3], 2)).status).toBe(403);
    expect((await reorder([3, 1, 2], [1, 2, 3], 4)).status).toBe(403);
    expect(await order()).toEqual([1, 2, 3]);
  });
  it.each([[1, 1, 2], [0, 1, 2], ['3', 1, 2], [], [1.5, 2, 3]].map((ids) => ({ ids })))(
    'rejects invalid IDs: $ids',
    async ({ ids }) => {
      expect((await reorder(ids)).status).toBe(400);
      expect(await order()).toEqual([1, 2, 3]);
    }
  );
  it('rejects a partial list and IDs from another folder without partial writes', async () => {
    const other = await Case.create(caseData('Other', 2));
    expect((await reorder([1, 2])).status).toBe(409);
    expect((await reorder([other.id, 1, 2])).status).toBe(409);
    expect(await order()).toEqual([1, 2, 3]);
  });
  it('rejects concurrent stale changes and additions', async () => {
    expect((await reorder([3, 1, 2])).status).toBe(200);
    expect((await reorder([2, 1, 3])).status).toBe(409);
    expect(await order()).toEqual([3, 1, 2]);
    const added = await Case.create(caseData('New'));
    expect((await reorder([1, 2, 3], [3, 1, 2])).status).toBe(409);
    expect(await order()).toEqual([3, 1, 2, added.id]);
  });
  it('rolls back the entire reorder if an update fails', async () => {
    const realUpdate = reorderModel.update.bind(reorderModel);
    vi.spyOn(reorderModel, 'update')
      .mockImplementationOnce(realUpdate)
      .mockRejectedValueOnce(new Error('Write failed'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await reorder([3, 1, 2])).status).toBe(500);
    expect(await order()).toEqual([1, 2, 3]);
    spy.mockRestore();
  });
  it('appends new, copied and imported cases after the manually ordered list', async () => {
    await reorder([3, 1, 2]);
    const copy = await Case.create({ ...(await Case.findByPk(1)).toJSON(), id: undefined });
    const imported = await Case.bulkCreate([caseData('Import 1'), caseData('Import 2')]);
    expect(await order()).toEqual([3, 1, 2, copy.id, ...imported.map((item) => item.id)]);
  });
  it('appends moved cases to the destination and keeps same-folder moves unchanged', async () => {
    const target = await Case.create(caseData('Existing', 2));
    await reorder([3, 1, 2]);
    const move = (caseIds, targetFolderId) =>
      request(app).put('/cases/move?projectId=1').set('Authorization', auth()).send({ caseIds, targetFolderId });
    expect((await move([3, 1], 2)).status).toBe(200);
    expect(await order(2)).toEqual([target.id, 3, 1]);
    expect((await move([target.id], 2)).status).toBe(200);
    expect(await order(2)).toEqual([target.id, 3, 1]);
    expect((await move([2], 3)).status).toBe(403);
    expect(await order()).toEqual([2]);
  });
});

it('migrates existing cases without changing content or the previous ID order, and supports rollback', async () => {
  const db = new Sequelize('sqlite::memory:', { logging: false });
  try {
    await db.query(
      'CREATE TABLE cases (id INTEGER PRIMARY KEY, folderId INTEGER, title TEXT, createdAt TEXT, updatedAt TEXT)'
    );
    await db.query(
      "INSERT INTO cases VALUES (8, 1, 'Second', '2020-01-01', '2020-01-02'), (3, 1, 'First', '2020-01-01', '2020-01-02'), (10, 2, 'Other', '2020-01-01', '2020-01-02')"
    );
    const [before] = await db.query('SELECT * FROM cases ORDER BY id');
    await up(db.getQueryInterface(), Sequelize);
    const [after] = await db.query('SELECT * FROM cases ORDER BY sortOrder, id');
    expect(after.map(withoutOrder)).toEqual(before);
    expect(after.map((row) => row.sortOrder)).toEqual([3, 8, 10]);
    await down(db.getQueryInterface());
    const [restored] = await db.query('SELECT * FROM cases ORDER BY id');
    expect(restored).toEqual(before);
  } finally {
    await db.close();
  }
});
