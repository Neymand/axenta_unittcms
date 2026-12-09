import { useContext, useEffect, useState } from 'react';
import { Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@heroui/react';
import { priorities } from '@/config/selection';
import { TokenContext } from '@/utils/TokenProvider';
import { fetchTags } from '@/utils/tagsControls';
import type { CasesMessages } from '@/types/case';
import type { PriorityMessages } from '@/types/priority';
import type { TagType } from '@/types/tag';

type Props = {
  projectId: string;
  count: number;
  messages: CasesMessages;
  priorityMessages: PriorityMessages;
  onClose: () => void;
  onSave: (changes: { priority?: number; tagIds: number[] }) => Promise<void>;
};

export default function CaseBulkEditDialog({ projectId, count, messages, priorityMessages, onClose, onSave }: Props) {
  const { token } = useContext(TokenContext);
  const [tags, setTags] = useState<TagType[]>();
  const [tagsFailed, setTagsFailed] = useState(false);
  const [priority, setPriority] = useState('keep');
  const [tagId, setTagId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchTags(token.access_token, projectId).then((result) => {
      if (!active) return;
      if (result === undefined) setTagsFailed(true);
      setTags(result ?? []);
    });
    return () => {
      active = false;
    };
  }, [token.access_token, projectId]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave({
        priority: priority === 'keep' ? undefined : Number(priority),
        tagIds: tagId ? [Number(tagId)] : [],
      });
      onClose();
    } catch (error) {
      setError(
        error instanceof Error && error.message === 'TAG_LIMIT' ? messages.bulkTagLimit : messages.bulkEditFailed
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} isDismissable={!saving} isKeyboardDismissDisabled={saving} hideCloseButton={saving}>
      <ModalContent>
        <ModalHeader>{messages.bulkEdit}</ModalHeader>
        <ModalBody>
          <p className="text-sm text-default-600">
            {count} {messages.casesSelected}
          </p>
          <label className="flex flex-col gap-1 text-sm">
            {messages.priority}
            <select
              className="rounded-medium border border-divider bg-background px-3 py-2"
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
              disabled={saving}
            >
              <option value="keep">{messages.keepPriority}</option>
              {priorities.map(({ uid }, index) => (
                <option key={uid} value={index}>
                  {priorityMessages[uid]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {messages.addExistingTags}
            <select
              className="rounded-medium border border-divider bg-background px-3 py-2 disabled:opacity-50"
              value={tagId}
              onChange={(event) => setTagId(event.target.value)}
              disabled={saving || !tags?.length}
              aria-busy={tags === undefined}
            >
              <option value="">{messages.selectTags}</option>
              {tags?.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>
            {tagsFailed && <span className="text-danger">{messages.bulkTagsLoadFailed}</span>}
            {!tagsFailed && tags?.length === 0 && <span className="text-default-500">{messages.bulkNoTags}</span>}
          </label>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="light" onPress={onClose} isDisabled={saving}>
            {messages.close}
          </Button>
          <Button
            color="primary"
            onPress={save}
            isLoading={saving}
            isDisabled={saving || (priority === 'keep' && !tagId)}
          >
            {messages.apply}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
