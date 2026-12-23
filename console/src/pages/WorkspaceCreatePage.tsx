import type { ReactElement } from 'react';
import { WorkspaceCreateDialog } from '../components/WorkspaceCreateDialog';
import { useWorkspaceCreate } from '../hooks/useWorkspaceCreate';
import { alertOf } from '../lib/workspaceCreateReducer';

export type WorkspaceCreatePageProps = {
  /** 취소·닫기·Esc. 여러 번 불려도 결과가 같아야 한다. */
  onClose: () => void;
  /** 201. 만든 이름을 넘긴다. 부모는 닫고 목록을 다시 읽는다. */
  onCreated: (name: string) => void;
  /** 만들어졌는지 모름. 부모는 목록을 다시 읽는다. */
  onResultUnknown: () => void;
};

/**
 * 만들기 대화상자 화면. 경로가 없고 목록 화면이 열 때 마운트, 닫을 때 언마운트한다(PLAN "설계
 * 결정"). 그래서 열 때마다 처음 상태이고, 닫으면 hook이 요청을 정리한다.
 */
export function WorkspaceCreatePage({
  onClose,
  onCreated,
  onResultUnknown,
}: WorkspaceCreatePageProps): ReactElement {
  const { state, nameRef, editName, selectSize, submit, retrySizes } =
    useWorkspaceCreate({ onCreated, onResultUnknown });
  return (
    <WorkspaceCreateDialog
      name={state.name}
      nameError={state.nameError}
      nameInputRef={nameRef}
      onNameChange={editName}
      sizes={state.sizes}
      onSelectSize={selectSize}
      onRetrySizes={retrySizes}
      alert={alertOf(state)}
      submitting={state.submitting}
      onSubmit={submit}
      onClose={onClose}
    />
  );
}
