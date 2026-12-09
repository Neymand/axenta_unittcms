function defineCase(sequelize, DataTypes) {
  const Case = sequelize.define('Case', {
    title: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    state: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    priority: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    type: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    automationStatus: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    description: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    template: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    preConditions: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    expectedResults: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    folderId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: 'folder',
        key: 'id',
      },
      onDelete: 'CASCADE',
    },
    sortOrder: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
  });

  // All creation paths (including imports and copies) append to the folder.
  Case.beforeCreate(async (testCase, options) => {
    const last = await Case.max('sortOrder', {
      where: { folderId: testCase.folderId },
      transaction: options.transaction,
    });
    testCase.sortOrder = (Number.isFinite(last) ? last : -1) + 1;
  });
  Case.beforeBulkCreate(async (cases, options) => {
    const nextByFolder = new Map();
    for (const testCase of cases) {
      if (!nextByFolder.has(testCase.folderId)) {
        const last = await Case.max('sortOrder', {
          where: { folderId: testCase.folderId },
          transaction: options.transaction,
        });
        nextByFolder.set(testCase.folderId, (Number.isFinite(last) ? last : -1) + 1);
      }
      testCase.sortOrder = nextByFolder.get(testCase.folderId);
      nextByFolder.set(testCase.folderId, testCase.sortOrder + 1);
    }
  });

  Case.associate = (models) => {
    Case.belongsTo(models.Folder, {
      foreignKey: 'folderId',
      onDelete: 'CASCADE',
    });
    Case.belongsToMany(models.Step, {
      through: 'caseSteps',
    });
    Case.belongsToMany(models.Tags, {
      through: 'caseTags',
      foreignKey: 'caseId',
      otherKey: 'tagId',
    });
  };

  return Case;
}

export default defineCase;
