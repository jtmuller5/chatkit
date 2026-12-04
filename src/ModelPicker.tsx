import React from 'react';
import {Pressable, Text, View} from 'react-native';

import {ModelLogo, modelMaker} from './ModelLogo';
import {Sheet, SheetHeading, SheetRow} from './Sheet';
import {useKit} from './theme';
import type {ChatEffort, ChatModel} from './types';

/**
 * WHICH MODEL ANSWERS: the configured models, under the headings they came with (the LLM
 * gateway's groups: Roles, Claude plan, Local servers…), and, when the app gives levels,
 * HOW HARD IT THINKS, as one row of chips above them. Picking a model closes the sheet;
 * picking a level does not, so both can be set in one visit.
 */
export function ModelPicker({
  open,
  onClose,
  models,
  selected,
  onSelect,
  title = 'Model',
  efforts,
  effort,
  onEffort,
}: {
  open: boolean;
  onClose: () => void;
  models: ChatModel[];
  selected?: string;
  onSelect: (id: string) => void;
  title?: string;
  /** The thinking levels to choose from; with none, or no [onEffort], there is no row. */
  efforts?: ChatEffort[];
  effort?: string;
  onEffort?: (id: string) => void;
}) {
  const {theme: t} = useKit();
  const groups: {name: string; models: ChatModel[]}[] = [];
  for (const m of models) {
    const name = m.group || '';
    const g = groups.find(x => x.name === name);
    if (g) g.models.push(m);
    else groups.push({name, models: [m]});
  }
  // When any model has a mark, every row keeps the space for one, so the names line up.
  const marked = models.some(m => modelMaker(m));
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {!!efforts?.length && !!onEffort && (
        <>
          <SheetHeading text="Thinking" />
          <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 6}}>
            {efforts.map(e => {
              const on = e.id === (effort ?? '');
              return (
                <Pressable
                  key={e.id || '-'}
                  accessibilityRole="radio"
                  accessibilityState={{selected: on}}
                  accessibilityLabel={`Thinking: ${e.label}`}
                  onPress={() => !on && onEffort(e.id)}
                  style={{height: 34, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 17, borderWidth: 1, borderColor: on ? t.accent : t.line, backgroundColor: on ? t.accent : 'transparent'}}>
                  <Text numberOfLines={1} style={{color: on ? t.onAccent : t.text, fontSize: 14, fontWeight: on ? '700' : '500'}}>
                    {e.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
      {groups.map(g => (
        <React.Fragment key={g.name || '-'}>
          {!!g.name && <SheetHeading text={g.name} />}
          {g.models.map(m => (
            <SheetRow
              key={m.id}
              label={m.label}
              leading={marked ? <View style={{width: 20, alignItems: 'center'}}>{modelMaker(m) && <ModelLogo model={m} size={20} />}</View> : undefined}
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

/** What the chip says after the model for a thinking level: its short name, or nothing
 * for a level with an empty short (the default, which needs no saying). */
export function effortName(efforts: ChatEffort[] | undefined, id: string | undefined): string {
  const e = efforts?.find(x => x.id === (id ?? ''));
  return e ? e.short ?? e.label : '';
}
