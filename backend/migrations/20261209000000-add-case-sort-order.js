export async function up(queryInterface, Sequelize) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn(
      'cases',
      'sortOrder',
      {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      { transaction }
    );
    // Preserve the existing ID order when upgrading an existing database.
    await queryInterface.sequelize.query('UPDATE cases SET sortOrder = id', { transaction });
    await queryInterface.addIndex('cases', ['folderId', 'sortOrder', 'id'], {
      name: 'cases_folder_sort_order',
      transaction,
    });
  });
}

export async function down(queryInterface) {
  await queryInterface.removeIndex('cases', 'cases_folder_sort_order');
  await queryInterface.removeColumn('cases', 'sortOrder');
}
