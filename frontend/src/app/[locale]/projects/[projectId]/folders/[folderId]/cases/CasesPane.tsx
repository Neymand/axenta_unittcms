'use client';
import { useState, useEffect, useContext, useCallback, useRef } from 'react';
import { addToast } from '@heroui/react';
import { useRouter, useSearchParams } from 'next/navigation';
import TestCaseTable from './TestCaseTable';
import CaseDialog from './CaseDialog';
import CaseMoveDialog from './CaseMoveDialog';
import CaseImportDialog from './CaseImportDialog';
import DeleteConfirmDialog from '@/components/DeleteConfirmDialog';
import { TokenContext } from '@/utils/TokenProvider';
import { fetchCases, createCase, deleteCases, exportCases, reorderCases, bulkEditCases } from '@/utils/caseControl';
import { CaseType, CasesMessages } from '@/types/case';
import { PriorityMessages } from '@/types/priority';
import { TestTypeMessages } from '@/types/testType';
import { LocaleCodeType } from '@/types/locale';
import { logError } from '@/utils/errorHandler';
import { parseQueryParam } from '@/utils/parseQueryParam';
import { onMoveEvent } from '@/utils/testCaseMoveEvent';

type Props = {
  projectId: string;
  folderId: string;
  messages: CasesMessages;
  priorityMessages: PriorityMessages;
  testTypeMessages: TestTypeMessages;
  locale: LocaleCodeType;
};

export default function CasesPane({
  projectId,
  folderId,
  messages,
  priorityMessages,
  testTypeMessages,
  locale,
}: Props) {
  const [cases, setCases] = useState<CaseType[]>([]);
  const [isReordering, setIsReordering] = useState(false);
  const reorderInFlight = useRef(false);
  const currentFolder = useRef(folderId);
  currentFolder.current = folderId;
  const fetchVersion = useRef(0);
  const [isCaseDialogOpen, setIsCaseDialogOpen] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<number[]>([]);
  const [typeFilter, setTypeFilter] = useState<number[]>([]);
  const [tagFilter, setTagFilter] = useState<number[]>([]);
  const [isDeleteConfirmDialogOpen, setIsDeleteConfirmDialogOpen] = useState(false);
  const [deleteCaseIds, setDeleteCaseIds] = useState<number[]>([]);

  const context = useContext(TokenContext);
  const router = useRouter();
  const searchParams = useSearchParams();

  const updateUrlParams = (updates: { search?: string; priority?: number[]; type?: number[]; tag?: number[] }) => {
    const currentParams = new URLSearchParams(searchParams.toString());

    if (updates.search) {
      currentParams.set('search', updates.search);
    } else {
      currentParams.delete('search');
    }

    if (updates.priority && updates.priority.length > 0) {
      currentParams.set('priority', updates.priority.join(','));
    } else {
      currentParams.delete('priority');
    }

    if (updates.type && updates.type.length > 0) {
      currentParams.set('type', updates.type.join(','));
    } else {
      currentParams.delete('type');
    }

    if (updates.tag && updates.tag.length > 0) {
      currentParams.set('tag', updates.tag.join(','));
    } else {
      currentParams.delete('tag');
    }

    const newUrl = `${window.location.pathname}?${currentParams.toString()}`;
    router.push(newUrl, { scroll: false });
  };

  const refreshCases = useCallback(async () => {
    const version = ++fetchVersion.current;
    if (!context.isSignedIn()) return;

    const searchParam = searchParams.get('search') || '';
    const priorityParam = parseQueryParam(searchParams.get('priority'));
    const typeParam = parseQueryParam(searchParams.get('type'));
    const tagParam = parseQueryParam(searchParams.get('tag'));

    setSearchFilter(searchParam);
    setPriorityFilter(priorityParam);
    setTypeFilter(typeParam);
    setTagFilter(tagParam);

    try {
      const data = await fetchCases(
        context.token.access_token,
        Number(folderId),
        searchParam || undefined,
        priorityParam.length > 0 ? priorityParam : undefined,
        typeParam.length > 0 ? typeParam : undefined,
        tagParam.length > 0 ? tagParam : undefined
      );
      if (version === fetchVersion.current && !reorderInFlight.current) setCases(data);
    } catch (error: unknown) {
      logError('Error fetching cases:', error);
    }
  }, [context, folderId, searchParams]);

  const handleReorderCases = async (orderedIds: number[]) => {
    if (reorderInFlight.current) return;
    const original = cases;
    const savingFolder = folderId;
    const byId = new Map(cases.map((testCase) => [testCase.id, testCase]));
    const reordered = orderedIds.map((id) => byId.get(id)).filter((item): item is CaseType => item !== undefined);
    if (
      reordered.length !== cases.length ||
      new Set(orderedIds).size !== cases.length ||
      reordered.some((item) => item.folderId !== Number(folderId))
    )
      return;
    reorderInFlight.current = true;
    ++fetchVersion.current;
    setIsReordering(true);
    setCases(reordered);
    try {
      await reorderCases(
        context.token.access_token,
        Number(folderId),
        orderedIds,
        original.map((item) => item.id)
      );
    } catch (error) {
      if (currentFolder.current === savingFolder) {
        setCases(original);
        addToast({ color: 'danger', title: messages.orderSaveFailed });
      }
      logError('Error saving case order', error);
    } finally {
      reorderInFlight.current = false;
      setIsReordering(false);
    }
  };

  useEffect(() => {
    if (!isReordering) refreshCases();
  }, [refreshCases, isReordering]);

  const closeDialog = () => setIsCaseDialogOpen(false);

  const onSubmit = async (title: string, description: string, createMore: boolean) => {
    const newCase = await createCase(context.token.access_token, folderId, title, description);
    setCases([...cases, newCase]);
    if (!createMore) {
      closeDialog();
    }
  };

  const closeDeleteConfirmDialog = () => {
    setIsDeleteConfirmDialogOpen(false);
    setDeleteCaseIds([]);
  };

  const onDeleteCase = (deleteCaseId: number) => {
    setDeleteCaseIds([deleteCaseId]);
    setIsDeleteConfirmDialogOpen(true);
  };

  const onDeleteCases = (deleteCaseIds: number[]) => {
    setDeleteCaseIds(deleteCaseIds);
    setIsDeleteConfirmDialogOpen(true);
  };

  const onConfirm = async () => {
    if (deleteCaseIds.length > 0) {
      await deleteCases(context.token.access_token, deleteCaseIds, Number(projectId));
      setCases(cases.filter((entry) => !deleteCaseIds.includes(entry.id)));
      closeDeleteConfirmDialog();
    }
  };

  const onExportCases = async (type: string) => {
    await exportCases(context.token.access_token, Number(folderId), type);
  };

  const handleFilterChange = (search: string, priorities: number[], types: number[], tag: number[]) => {
    setSearchFilter(search);
    setPriorityFilter(priorities);
    setTypeFilter(types);
    setTagFilter(tag);
    updateUrlParams({ search: search, priority: priorities, type: types, tag: tag });
  };

  // **************************************************************************
  // Move/Clone cases
  // **************************************************************************
  const [isMoveDialogOpen, setIsMoveDialogOpen] = useState(false);
  const [selectedCaseIds, setSelectedCaseIds] = useState<number[]>([]);
  const [targetFolderId, setTargetFolderId] = useState<number | undefined>(undefined);
  const openMoveDialog = useCallback((caseIds: number[], folderId?: number) => {
    setSelectedCaseIds(caseIds);
    setTargetFolderId(folderId);
    setIsMoveDialogOpen(true);
  }, []);

  const handleMoved = () => {
    setCases((prev) => prev.filter((c) => !selectedCaseIds.includes(c.id)));
  };

  useEffect(() => {
    const unsubscribe = onMoveEvent(async (e) => {
      const { testCaseIds, targetFolderId } = e.detail;
      openMoveDialog(testCaseIds, targetFolderId);
    });
    return unsubscribe;
  }, [openMoveDialog]);

  // **************************************************************************
  // Import cases
  // **************************************************************************
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const handleImport = () => {
    refreshCases();
    setIsImportDialogOpen(false);
    addToast({
      title: 'Success',
      color: 'success',
      description: messages.casesImported,
    });
  };

  return (
    <>
      <TestCaseTable
        key={folderId}
        onReorderCases={handleReorderCases}
        onBulkEdit={async (ids, changes) => {
          await bulkEditCases(context.token.access_token, folderId, ids, changes);
          if (currentFolder.current === folderId) {
            await refreshCases();
            addToast({ color: 'success', title: messages.bulkEditSaved });
          }
        }}
        isReordering={isReordering}
        projectId={projectId}
        isDisabled={!context.isProjectDeveloper(Number(projectId))}
        cases={cases}
        onCreateCase={() => setIsCaseDialogOpen(true)}
        onDeleteCase={onDeleteCase}
        onDeleteCases={onDeleteCases}
        onShowImportDialog={() => setIsImportDialogOpen(true)}
        onExportCases={onExportCases}
        onFilterChange={handleFilterChange}
        activeSearchFilter={searchFilter}
        activePriorityFilters={priorityFilter}
        activeTypeFilters={typeFilter}
        activeTagFilters={tagFilter}
        messages={messages}
        priorityMessages={priorityMessages}
        testTypeMessages={testTypeMessages}
        locale={locale}
      />

      <CaseDialog isOpen={isCaseDialogOpen} onCancel={closeDialog} onSubmit={onSubmit} messages={messages} />

      <CaseMoveDialog
        isOpen={isMoveDialogOpen}
        testCaseIds={selectedCaseIds}
        projectId={projectId}
        targetFolderId={targetFolderId}
        isDisabled={!context.isProjectDeveloper(Number(projectId))}
        onCancel={() => setIsMoveDialogOpen(false)}
        onMoved={handleMoved}
        messages={messages}
        token={context.token.access_token}
      />

      <CaseImportDialog
        isOpen={isImportDialogOpen}
        folderId={Number(folderId)}
        isDisabled={!context.isProjectDeveloper(Number(projectId))}
        onImport={handleImport}
        onCancel={() => setIsImportDialogOpen(false)}
        messages={messages}
        token={context.token.access_token}
      />

      <DeleteConfirmDialog
        isOpen={isDeleteConfirmDialogOpen}
        onCancel={closeDeleteConfirmDialog}
        onConfirm={onConfirm}
        closeText={messages.close}
        confirmText={messages.areYouSure}
        deleteText={messages.delete}
      />
    </>
  );
}
