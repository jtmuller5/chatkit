import React from 'react';

import {Sheet, SheetHeading, SheetRow} from './Sheet';
import type {ChatModel} from './types';

/**
 * WHICH MODEL ANSWERS: the configured models, under the headings they came with (the LLM
 * gateway's groups: Roles, Claude plan, Local servers…). The sheet lists the models and
 * nothing else; picking one closes it.
 */
export function ModelPicker({
  open,
  onClose,
  models,
  selected,
  onSelect,
  title = 'Model',
}: {
  open: boolean;
  onClose: () => void;
  models: ChatModel[];
  selected?: string;
  onSelect: (id: string) => void;
  title?: string;
}) {
  const groups: {name: string; models: ChatModel[]}[] = [];
  for (const m of models) {
    const name = m.group || '';
    const g = groups.find(x => x.name === name);
    if (g) g.models.push(m);
    else groups.push({name, models: [m]});
  }
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {groups.map(g => (
        <React.Fragment key={g.name || '-'}>
          {!!g.name && <SheetHeading text={g.name} />}
          {g.models.map(m => (
            <SheetRow
              key={m.id}
              label={m.label}
              detail={m.unavailable}
              disabled={!!m.unavailable}
              selected={m.id === selected}
              onPress={() => {
                onClose();
                if (m.id !== selected) onSelect(m.id);
              }}
            />
          ))}
        </React.Fragment>
      ))}
    </Sheet>
  );
}

/** What the composer's chip says for a model id: its short name, else its label, else the id. */
export function modelName(models: ChatModel[] | undefined, id: string | undefined): string {
  const m = models?.find(x => x.id === (id ?? ''));
  return m ? m.short || m.label : id || 'Model';
}
