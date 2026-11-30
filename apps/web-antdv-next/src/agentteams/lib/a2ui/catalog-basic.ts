import type { ComponentApi } from '@a2ui/web_core/v0_9';

import type { CSSProperties, VNodeChild } from 'vue';

import type {
  BuildChild,
  CatalogRenderProps,
  VueComponentImplementation,
} from './catalog-renderer';

import {
  defineComponent,
  Fragment,
  h,
  nextTick,
  onMounted,
  ref,
  useId,
} from 'vue';

import { Catalog } from '@a2ui/web_core/v0_9';
import {
  AudioPlayerApi,
  BASIC_FUNCTIONS,
  BasicCatalogThemeSchema,
  ButtonApi,
  CardApi,
  CheckBoxApi,
  ChoicePickerApi,
  ColumnApi,
  DateTimeInputApi,
  DividerApi,
  IconApi,
  ImageApi,
  injectBasicCatalogStyles,
  ListApi,
  ModalApi,
  RowApi,
  SliderApi,
  TabsApi,
  TextApi,
  TextFieldApi,
  VideoApi,
} from '@a2ui/web_core/v0_9/basic_catalog';

import {
  catalogRenderProps,
  createComponentImplementation,
} from './catalog-renderer';

type ChildRef = string | { basePath?: string; id: string };
type CssModule = Record<string, string | undefined>;
type SetValue = (value: unknown) => void;

function basic(
  api: ComponentApi,
  setup: (renderProps: CatalogRenderProps) => () => VNodeChild,
): VueComponentImplementation {
  return createComponentImplementation(
    api,
    defineComponent({
      name: api.name,
      props: catalogRenderProps,
      setup(renderProps) {
        onMounted(() => {
          if (document.adoptedStyleSheets) {
            injectBasicCatalogStyles();
          }
        });
        return setup(renderProps);
      },
    }),
  );
}

function controlled(apply: () => void, sync: () => void) {
  try {
    apply();
  } finally {
    void nextTick(sync);
  }
}

const mapJustify = (j: unknown) => {
  switch (j) {
    case 'center': {
      return 'center';
    }
    case 'end': {
      return 'flex-end';
    }
    case 'spaceAround': {
      return 'space-around';
    }
    case 'spaceBetween': {
      return 'space-between';
    }
    case 'spaceEvenly': {
      return 'space-evenly';
    }
    case 'start': {
      return 'flex-start';
    }
    case 'stretch': {
      return 'stretch';
    }
    default: {
      return 'flex-start';
    }
  }
};

const mapAlign = (a: unknown) => {
  switch (a) {
    case 'center': {
      return 'center';
    }
    case 'end': {
      return 'flex-end';
    }
    case 'start': {
      return 'flex-start';
    }
    case 'stretch': {
      return 'stretch';
    }
    default: {
      return 'stretch';
    }
  }
};

const getBaseLeafStyle = (): CSSProperties => ({
  boxSizing: 'border-box',
});

const getBaseContainerStyle = (): CSSProperties => ({
  boxSizing: 'border-box',
});

const getWeightStyle = (weight: unknown): CSSProperties => {
  if (typeof weight !== 'number') return {};
  return { flex: `${weight}`, minWidth: 0, minHeight: 0 };
};

let warningLogged = false;

const textStyles: CssModule = {};
const NON_MARKDOWN_VARIANTS = new Set([
  'caption',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
]);

const Text = basic(TextApi, (renderProps) => {
  onMounted(() => {
    if (!warningLogged) {
      console.warn(
        '[useMarkdown]',
        "can't render markdown because no markdown renderer is configured.\n",
        'Use `@a2ui/markdown-it`, or your own markdown renderer.',
      );
      warningLogged = true;
    }
  });
  return () => {
    const { props } = renderProps;
    const text =
      typeof props.text === 'string' ? props.text : String(props.text ?? '');
    const variant = props.variant as string | undefined;
    const style = {
      ...getBaseLeafStyle(),
      ...getWeightStyle(props.weight),
    };
    if (variant && NON_MARKDOWN_VARIANTS.has(variant)) {
      const isCaption = variant === 'caption';
      const className = [
        textStyles.a2uiText,
        isCaption ? textStyles.a2uiCaption : variant,
      ].join(' ');
      if (isCaption) {
        return h('span', { class: className, style }, [h('em', text)]);
      }
      return h('div', { class: className, style }, [h(variant, text)]);
    }
    const className = [textStyles.a2uiText, variant || 'body'].join(' ');
    return h(
      'div',
      { class: `${className} no-markdown-renderer`, style },
      text,
    );
  };
});

const Image = basic(ImageApi, (renderProps) => () => {
  const { props } = renderProps;
  const mapFit = (fit: unknown) => {
    if (fit === 'scaleDown') return 'scale-down';
    return (fit || 'fill') as CSSProperties['objectFit'];
  };
  const style: CSSProperties = {
    ...getBaseLeafStyle(),
    ...getWeightStyle(props.weight),
    objectFit: mapFit(props.fit),
    display: 'block',
    borderRadius: 'var(--a2ui-image-border-radius, 0)',
  };
  switch (props.variant) {
    case 'avatar': {
      style.width = 'var(--a2ui-image-avatar-size, 40px)';
      style.height = 'var(--a2ui-image-avatar-size, 40px)';
      style.borderRadius = '50%';
      break;
    }
    case 'header': {
      style.height = 'var(--a2ui-image-header-size, 200px)';
      style.objectFit = 'cover';
      break;
    }
    case 'icon': {
      style.width = 'var(--a2ui-image-icon-size, 24px)';
      style.height = 'var(--a2ui-image-icon-size, 24px)';
      break;
    }
    case 'largeFeature': {
      style.maxHeight = 'var(--a2ui-image-large-feature-size, 400px)';
      break;
    }
    case 'smallFeature': {
      style.maxWidth = 'var(--a2ui-image-small-feature-size, 100px)';
      break;
    }
  }
  return h('img', {
    src: props.url as string | undefined,
    alt: (props.description as string | undefined) || '',
    style,
  });
});

const ICON_NAME_OVERRIDES: Record<string, string | undefined> = {
  play: 'play_arrow',
  rewind: 'fast_rewind',
  favoriteOff: 'favorite_border',
  starOff: 'star_border',
};

function toMaterialSymbol(str: string) {
  return (
    ICON_NAME_OVERRIDES[str] ??
    str.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
  );
}

const Icon = basic(IconApi, (renderProps) => () => {
  const { name } = renderProps.props;
  const baseStyle: CSSProperties = {
    ...getBaseLeafStyle(),
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 'var(--a2ui-icon-size, var(--a2ui-font-size-xl, 24px))',
    color: 'var(--a2ui-icon-color, inherit)',
    lineHeight: 1,
  };
  if (typeof name === 'object' && name !== null && 'svgPath' in name) {
    const path = name.svgPath as string;
    return h(
      'svg',
      {
        class: 'a2ui-icon svg',
        viewBox: '0 0 24 24',
        style: {
          ...baseStyle,
          fill: 'currentColor',
          width: 'var(--a2ui-icon-size, 24px)',
          height: 'var(--a2ui-icon-size, 24px)',
        },
      },
      [h('path', { d: path })],
    );
  }
  const iconName = typeof name === 'string' ? toMaterialSymbol(name) : '';
  const fontStyle: CSSProperties = {
    ...baseStyle,
    fontFamily:
      'var(--a2ui-icon-font-family, "Material Symbols Outlined", sans-serif)',
    fontVariationSettings: 'var(--a2ui-icon-font-variation-settings, "FILL" 1)',
    fontWeight: 'normal',
    fontStyle: 'normal',
    letterSpacing: 'normal',
    textTransform: 'none',
  };
  return h(
    'span',
    { class: 'material-symbols-outlined', style: fontStyle },
    iconName,
  );
});

const Video = basic(VideoApi, (renderProps) => () => {
  const style: CSSProperties = {
    ...getBaseLeafStyle(),
    width: '100%',
    height: 'auto',
    borderRadius: 'var(--a2ui-video-border-radius, 0)',
  };
  return h('video', {
    src: renderProps.props.url as string | undefined,
    controls: true,
    style,
  });
});

const AudioPlayer = basic(AudioPlayerApi, (renderProps) => () => {
  const { props } = renderProps;
  const description = props.description as string | undefined;
  const containerStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--a2ui-spacing-xs, 0.25rem)',
    background: 'var(--a2ui-audioplayer-background, transparent)',
    borderRadius: 'var(--a2ui-audioplayer-border-radius, 0)',
    padding: 'var(--a2ui-audioplayer-padding, 0)',
  };
  return h('div', { style: containerStyle }, [
    description
      ? h(
          'span',
          {
            style: {
              fontSize: 'var(--a2ui-font-size-xs, 0.75rem)',
              color: 'var(--a2ui-text-caption-color, light-dark(#666, #aaa))',
            },
          },
          description,
        )
      : null,
    h('audio', { src: props.url as string | undefined, controls: true }),
  ]);
});

function renderChildList(
  childList: unknown,
  buildChild: BuildChild,
): VNodeChild {
  if (!Array.isArray(childList)) return null;
  return (childList as ChildRef[]).map((childRef, index) => {
    if (typeof childRef === 'string') {
      return h(Fragment, { key: `${childRef}-${index}` }, [
        buildChild(childRef),
      ]);
    }
    return h(Fragment, { key: `${childRef.id}-${childRef.basePath}` }, [
      buildChild(childRef.id, childRef.basePath),
    ]);
  });
}

const Row = basic(RowApi, (renderProps) => () => {
  const { buildChild, props } = renderProps;
  return h(
    'div',
    {
      style: {
        ...getWeightStyle(props.weight),
        display: 'flex',
        flexDirection: 'row',
        justifyContent: mapJustify(props.justify),
        alignItems: mapAlign(props.align),
        gap: 'var(--a2ui-row-gap, var(--a2ui-spacing-m))',
      },
    },
    [renderChildList(props.children, buildChild)],
  );
});

const Column = basic(ColumnApi, (renderProps) => () => {
  const { buildChild, props } = renderProps;
  return h(
    'div',
    {
      style: {
        ...getWeightStyle(props.weight),
        display: 'flex',
        flexDirection: 'column',
        justifyContent: mapJustify(props.justify),
        alignItems: mapAlign(props.align),
        gap: 'var(--a2ui-column-gap, var(--a2ui-spacing-m))',
      },
    },
    [renderChildList(props.children, buildChild)],
  );
});

const List = basic(ListApi, (renderProps) => () => {
  const { buildChild, props } = renderProps;
  const isHorizontal = props.direction === 'horizontal';
  const style: CSSProperties = {
    display: 'flex',
    flexDirection: isHorizontal ? 'row' : 'column',
    alignItems: mapAlign(props.align),
    overflowX: isHorizontal ? 'auto' : 'hidden',
    overflowY: isHorizontal ? 'hidden' : 'auto',
    gap: 'var(--a2ui-list-gap, var(--a2ui-spacing-s))',
    padding: 'var(--a2ui-list-padding, 0)',
  };
  return h('div', { style }, [renderChildList(props.children, buildChild)]);
});

const Card = basic(CardApi, (renderProps) => () => {
  const { buildChild, props } = renderProps;
  const child = props.child as string | undefined;
  const style: CSSProperties = {
    ...getBaseContainerStyle(),
    ...getWeightStyle(props.weight),
    display: 'block',
    border: 'var(--a2ui-card-border, var(--a2ui-border))',
    borderRadius:
      'var(--a2ui-card-border-radius, var(--a2ui-border-radius, 8px))',
    padding: 'var(--a2ui-card-padding, var(--a2ui-spacing-m, 16px))',
    background: 'var(--a2ui-card-background, var(--a2ui-color-surface, #fff))',
    color: 'var(--a2ui-color-on-surface, #333)',
    boxShadow: 'var(--a2ui-card-box-shadow, 0 2px 4px rgba(0,0,0,0.1))',
    margin: 'var(--a2ui-card-margin, var(--a2ui-spacing-m))',
  };
  return h('div', { class: 'a2ui-card', style }, [
    child ? buildChild(child) : null,
  ]);
});

const Tabs = basic(TabsApi, (renderProps) => {
  const selectedIndex = ref(0);
  return () => {
    const { buildChild, props } = renderProps;
    const tabs = (props.tabs || []) as { child: string; title?: string }[];
    const activeTab = tabs[selectedIndex.value];
    const tabsContainer: CSSProperties = {
      display: 'block',
    };
    const tabsHeaders: CSSProperties = {
      display: 'flex',
      gap: 'var(--a2ui-spacing-xs, 0.25rem)',
      borderBottom:
        'var(--a2ui-tabs-border, var(--a2ui-border-width, 1px) solid var(--a2ui-color-border, #ccc))',
      marginBottom: 'var(--a2ui-spacing-m, 0.5rem)',
    };
    const tabsHeaderBase: CSSProperties = {
      padding: 'var(--a2ui-spacing-m, 0.5rem) var(--a2ui-spacing-l, 1rem)',
      background: 'var(--a2ui-tabs-header-background, transparent)',
      color: 'var(--a2ui-tabs-header-color, var(--a2ui-color-on-surface))',
      border: 'none',
      borderRadius:
        'var(--a2ui-border-radius, 0.25rem) var(--a2ui-border-radius, 0.25rem) 0 0',
      cursor: 'pointer',
      fontFamily: 'inherit',
    };
    const tabsHeaderActive: CSSProperties = {
      background:
        'var(--a2ui-tabs-header-background-active, var(--a2ui-color-secondary, #eee))',
      color:
        'var(--a2ui-tabs-header-color-active, var(--a2ui-color-on-secondary, #333))',
    };
    const content: CSSProperties = {
      padding:
        'var(--a2ui-tabs-content-padding, 0 var(--a2ui-spacing-m, 0.5rem))',
    };
    return h('div', { style: tabsContainer }, [
      h(
        'div',
        { style: tabsHeaders },
        tabs.map((tab, i) =>
          h(
            'button',
            {
              key: i,
              class: `a2ui-tabs-header a2ui-tab-button ${selectedIndex.value === i ? 'active' : ''}`,
              onClick: () => {
                selectedIndex.value = i;
              },
              style: {
                ...tabsHeaderBase,
                ...(selectedIndex.value === i ? tabsHeaderActive : {}),
              },
            },
            tab.title,
          ),
        ),
      ),
      h('div', { style: content }, [
        activeTab ? buildChild(activeTab.child) : null,
      ]),
    ]);
  };
});

const Divider = basic(DividerApi, (renderProps) => () => {
  const isVertical = renderProps.props.axis === 'vertical';
  const style: CSSProperties = {
    border: 'none',
    backgroundColor: 'var(--a2ui-color-border, #ccc)',
  };
  if (isVertical) {
    style.width = 'var(--a2ui-border-width, 1px)';
    style.height = '100%';
    style.margin =
      '0 var(--a2ui-divider-spacing, var(--a2ui-spacing-m, 0.5rem))';
  } else {
    style.width = '100%';
    style.height = 'var(--a2ui-border-width, 1px)';
    style.margin =
      'var(--a2ui-divider-spacing, var(--a2ui-spacing-m, 0.5rem)) 0';
  }
  return h('div', { style });
});

const Modal = basic(ModalApi, (renderProps) => {
  const isOpen = ref(false);
  return () => {
    const { buildChild, props } = renderProps;
    const trigger = props.trigger as string | undefined;
    const content = props.content as string | undefined;
    return [
      h(
        'div',
        {
          class: 'a2ui-modal-trigger',
          onClick: () => {
            isOpen.value = true;
          },
          style: { display: 'inline-block' },
        },
        [trigger ? buildChild(trigger) : null],
      ),
      isOpen.value
        ? h(
            'div',
            {
              class: 'a2ui-modal-overlay',
              style: {
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor:
                  'var(--a2ui-modal-overlay-color, rgba(0, 0, 0, 0.5))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 1000,
              },
              onClick: () => {
                isOpen.value = false;
              },
            },
            [
              h(
                'div',
                {
                  style: {
                    backgroundColor: 'var(--a2ui-color-surface, #fff)',
                    padding:
                      'var(--a2ui-modal-padding, var(--a2ui-spacing-l, 24px))',
                    borderRadius:
                      'var(--a2ui-modal-border-radius, var(--a2ui-border-radius, 8px))',
                    maxWidth: '90%',
                    maxHeight: '90%',
                    overflow: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    color: 'var(--a2ui-color-on-surface, inherit)',
                  },
                  onClick: (e: MouseEvent) => e.stopPropagation(),
                },
                [
                  h(
                    'div',
                    { style: { display: 'flex', justifyContent: 'flex-end' } },
                    [
                      h(
                        'button',
                        {
                          class: 'a2ui-modal-close',
                          onClick: () => {
                            isOpen.value = false;
                          },
                          style: {
                            border: 'none',
                            background: 'none',
                            fontSize: 'var(--a2ui-font-size-xl, 1.5rem)',
                            cursor: 'pointer',
                            padding: 'var(--a2ui-spacing-xs, 4px)',
                            color: 'var(--a2ui-color-on-surface, inherit)',
                          },
                        },
                        '×',
                      ),
                    ],
                  ),
                  h('div', { style: { flex: 1 } }, [
                    content ? buildChild(content) : null,
                  ]),
                ],
              ),
            ],
          )
        : null,
    ];
  };
});

const buttonStyles: CssModule = {};

const Button = basic(ButtonApi, (renderProps) => () => {
  const { buildChild, props } = renderProps;
  const child = props.child as string | undefined;
  const classes = [buttonStyles.button];
  if (props.variant === 'primary') {
    classes.push(buttonStyles.primary);
  } else if (props.variant === 'borderless') {
    classes.push(buttonStyles.borderless);
  }
  return h(
    'button',
    {
      class: classes.join(' '),
      onClick: props.action as ((event: MouseEvent) => void) | undefined,
      disabled: props.isValid === false,
    },
    [child ? buildChild(child) : null],
  );
});

const textFieldStyles: CssModule = {};

const TextField = basic(TextFieldApi, (renderProps) => {
  const uniqueId = useId();
  const onChange = (e: Event) => {
    const el = e.target as HTMLInputElement | HTMLTextAreaElement;
    controlled(
      () => (renderProps.props.setValue as SetValue)(el.value),
      () => {
        const value = String(renderProps.props.value || '');
        if (el.value !== value) el.value = value;
      },
    );
  };
  return () => {
    const { props } = renderProps;
    const label = props.label as string | undefined;
    const validationErrors = props.validationErrors as string[] | undefined;
    const isLong = props.variant === 'longText';
    let type = 'text';
    if (props.variant === 'number') {
      type = 'number';
    } else if (props.variant === 'obscured') {
      type = 'password';
    }
    const hasError = validationErrors && validationErrors.length > 0;
    const inputClasses = `${textFieldStyles.input} ${hasError ? textFieldStyles.invalid : ''}`;
    return h('div', { class: textFieldStyles.host }, [
      label
        ? h('label', { for: uniqueId, class: textFieldStyles.label }, label)
        : null,
      isLong
        ? h('textarea', {
            id: uniqueId,
            class: inputClasses,
            value: props.value || '',
            onInput: onChange,
          })
        : h('input', {
            id: uniqueId,
            type,
            class: inputClasses,
            value: props.value || '',
            onInput: onChange,
          }),
      hasError
        ? h('span', { class: textFieldStyles.error }, validationErrors[0])
        : null,
    ]);
  };
});

const CheckBox = basic(CheckBoxApi, (renderProps) => {
  const uniqueId = useId();
  const onChange = (e: Event) => {
    const el = e.target as HTMLInputElement;
    controlled(
      () => (renderProps.props.setValue as SetValue)(el.checked),
      () => {
        el.checked = !!renderProps.props.value;
      },
    );
  };
  return () => {
    const { props } = renderProps;
    const label = props.label as string | undefined;
    const validationErrors = props.validationErrors as string[] | undefined;
    const hasError = validationErrors && validationErrors.length > 0;
    const containerStyle: CSSProperties = {
      display: 'flex',
      flexDirection: 'column',
      margin: 'var(--a2ui-checkbox-margin, var(--a2ui-spacing-m))',
    };
    const rowStyle: CSSProperties = {
      display: 'flex',
      alignItems: 'center',
      gap: 'var(--a2ui-checkbox-gap, var(--a2ui-spacing-s, 0.5rem))',
    };
    const inputBaseStyle: CSSProperties = {
      cursor: 'pointer',
      width: 'var(--a2ui-checkbox-size, 1rem)',
      height: 'var(--a2ui-checkbox-size, 1rem)',
      background: 'var(--a2ui-checkbox-background, inherit)',
      border: 'var(--a2ui-checkbox-border, var(--a2ui-border))',
      borderRadius: 'var(--a2ui-checkbox-border-radius, 4px)',
      outline: 'none',
    };
    const inputErrorStyle: CSSProperties = {
      outline: '1px solid var(--a2ui-checkbox-color-error, red)',
    };
    const labelBaseStyle: CSSProperties = {
      cursor: 'pointer',
      color: 'var(--a2ui-color-on-surface, inherit)',
      fontSize:
        'var(--a2ui-checkbox-label-font-size, var(--a2ui-label-font-size, var(--a2ui-font-size-s)))',
      fontWeight:
        'var(--a2ui-checkbox-label-font-weight, var(--a2ui-label-font-weight, bold))',
    };
    const labelErrorStyle: CSSProperties = {
      color: 'var(--a2ui-checkbox-color-error, red)',
    };
    const errorStyle: CSSProperties = {
      fontSize: 'var(--a2ui-font-size-xs, 0.75rem)',
      color: 'var(--a2ui-checkbox-color-error, red)',
      marginTop: '4px',
    };
    return h('div', { style: containerStyle }, [
      h('div', { style: rowStyle }, [
        h('input', {
          id: uniqueId,
          type: 'checkbox',
          checked: !!props.value,
          onChange,
          style: {
            ...inputBaseStyle,
            ...(hasError ? inputErrorStyle : {}),
          },
        }),
        label
          ? h(
              'label',
              {
                for: uniqueId,
                style: {
                  ...labelBaseStyle,
                  ...(hasError ? labelErrorStyle : {}),
                },
              },
              label,
            )
          : null,
      ]),
      hasError ? h('span', { style: errorStyle }, validationErrors[0]) : null,
    ]);
  };
});

const choicePickerStyles: CssModule = {};

const ChoicePicker = basic(ChoicePickerApi, (renderProps) => {
  const filter = ref('');
  const groupName = useId();
  return () => {
    const { props } = renderProps;
    const label = props.label as string | undefined;
    const values: unknown[] = Array.isArray(props.value) ? props.value : [];
    const isMutuallyExclusive = props.variant === 'mutuallyExclusive';
    const onToggle = (val: unknown) => {
      const setValue = props.setValue as SetValue;
      if (isMutuallyExclusive) {
        setValue([val]);
      } else {
        const newValues = values.includes(val)
          ? values.filter((v) => v !== val)
          : [...values, val];
        setValue(newValues);
      }
    };
    const options = (
      (props.options || []) as { label: string; value: unknown }[]
    ).filter(
      (opt) =>
        !props.filterable ||
        filter.value === '' ||
        String(opt.label).toLowerCase().includes(filter.value.toLowerCase()),
    );
    const listClasses = `${choicePickerStyles.options} ${props.displayStyle === 'chips' ? choicePickerStyles.chips : ''}`;
    return h('div', { class: choicePickerStyles.host }, [
      label ? h('strong', { class: choicePickerStyles.label }, label) : null,
      props.filterable
        ? h('input', {
            type: 'text',
            placeholder: 'Filter options...',
            value: filter.value,
            onInput: (e: Event) => {
              filter.value = (e.target as HTMLInputElement).value;
            },
            class: choicePickerStyles.filterInput,
          })
        : null,
      h(
        'div',
        { class: listClasses },
        options.map((opt, i) => {
          const isSelected = values.includes(opt.value);
          if (props.displayStyle === 'chips') {
            return h(
              'button',
              {
                key: i,
                onClick: () => onToggle(opt.value),
                class: `${choicePickerStyles.chip} chip ${isSelected ? `${choicePickerStyles.selected} selected` : ''}`,
                'aria-pressed': isSelected,
              },
              opt.label,
            );
          }
          return h('label', { key: i, class: choicePickerStyles.optionLabel }, [
            h('input', {
              type: isMutuallyExclusive ? 'radio' : 'checkbox',
              checked: isSelected,
              onChange: (e: Event) => {
                const el = e.target as HTMLInputElement;
                controlled(
                  () => onToggle(opt.value),
                  () => {
                    const current: unknown[] = Array.isArray(
                      renderProps.props.value,
                    )
                      ? renderProps.props.value
                      : [];
                    el.checked = current.includes(opt.value);
                  },
                );
              },
              name: isMutuallyExclusive ? groupName : undefined,
            }),
            h('span', { class: choicePickerStyles.optionText }, opt.label),
          ]);
        }),
      ),
    ]);
  };
});

const Slider = basic(SliderApi, (renderProps) => {
  const uniqueId = useId();
  const onChange = (e: Event) => {
    const el = e.target as HTMLInputElement;
    controlled(
      () => (renderProps.props.setValue as SetValue)(Number(el.value)),
      () => {
        const value = String(renderProps.props.value ?? 0);
        if (el.value !== value) el.value = value;
      },
    );
  };
  return () => {
    const { props } = renderProps;
    const label = props.label as string | undefined;
    const value = props.value as number | undefined;
    const containerStyle: CSSProperties = {
      display: 'flex',
      flexDirection: 'column',
      gap: 'var(--a2ui-spacing-xs, 0.25rem)',
      margin: 'var(--a2ui-slider-margin, var(--a2ui-spacing-m))',
    };
    const headerStyle: CSSProperties = {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
    };
    const labelStyle: CSSProperties = {
      fontSize:
        'var(--a2ui-slider-label-font-size, var(--a2ui-label-font-size, var(--a2ui-font-size-s)))',
      fontWeight:
        'var(--a2ui-slider-label-font-weight, var(--a2ui-label-font-weight, bold))',
    };
    const valueStyle: CSSProperties = {
      fontSize: 'var(--a2ui-font-size-xs, 0.75rem)',
      color: 'var(--a2ui-text-caption-color, light-dark(#666, #aaa))',
    };
    const inputStyle: CSSProperties = {
      width: '100%',
      cursor: 'pointer',
      accentColor:
        'var(--a2ui-slider-thumb-color, var(--a2ui-color-primary, #007bff))',
      background:
        'var(--a2ui-slider-track-color, var(--a2ui-color-secondary, #e9ecef))',
    };
    return h('div', { style: containerStyle }, [
      h('div', { style: headerStyle }, [
        label ? h('label', { for: uniqueId, style: labelStyle }, label) : null,
        h('span', { style: valueStyle }, value),
      ]),
      h('input', {
        id: uniqueId,
        type: 'range',
        min: (props.min as number | undefined) ?? 0,
        max: props.max as number | undefined,
        value: value ?? 0,
        onInput: onChange,
        style: inputStyle,
      }),
    ]);
  };
});

if (typeof document !== 'undefined') {
  const styleId = 'a2ui-date-time-input-webkit-styles';
  if (!document.querySelector(`#${styleId}`)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      .a2ui-date-time-input::-webkit-datetime-edit,
      .a2ui-date-time-input::-webkit-datetime-edit-fields-wrapper {
        color: var(--a2ui-datetimeinput-color, var(--a2ui-color-on-input, #333));
      }
    `;
    document.head.append(style);
  }
}

function normalizeDateTimeValue(value: string | undefined, type: string) {
  if (!value) return '';
  const hasT = value.includes('T');
  const split = value.split('T');
  const datePart = (hasT ? split[0] : value)?.slice(0, 10) ?? '';
  const timePart = (hasT ? split[1] : value)?.slice(0, 5) ?? '';
  switch (type) {
    case 'date': {
      return datePart;
    }
    case 'datetime-local': {
      return `${datePart}T${timePart}`;
    }
    case 'time': {
      return timePart;
    }
  }
  return '';
}

function dateTimeInputType(props: Record<string, unknown>) {
  let type = 'datetime-local';
  if (props.enableDate && !props.enableTime) type = 'date';
  if (!props.enableDate && props.enableTime) type = 'time';
  return type;
}

const DateTimeInput = basic(DateTimeInputApi, (renderProps) => {
  const uniqueId = useId();
  const onChange = (e: Event) => {
    const el = e.target as HTMLInputElement;
    controlled(
      () => (renderProps.props.setValue as SetValue)(el.value),
      () => {
        const { props } = renderProps;
        const value = normalizeDateTimeValue(
          props.value as string | undefined,
          dateTimeInputType(props),
        );
        if (el.value !== value) el.value = value;
      },
    );
  };
  return () => {
    const { props } = renderProps;
    const label = props.label as string | undefined;
    if (!(props.enableDate || props.enableTime)) return null;
    const type = dateTimeInputType(props);
    const normalizedValue = normalizeDateTimeValue(
      props.value as string | undefined,
      type,
    );
    const style: CSSProperties = {
      backgroundColor:
        'var(--a2ui-datetimeinput-background, var(--a2ui-color-input, #fff))',
      color:
        'var(--a2ui-datetimeinput-color, var(--a2ui-color-on-input, #333))',
      border: 'var(--a2ui-datetimeinput-border, var(--a2ui-border))',
      borderRadius:
        'var(--a2ui-datetimeinput-border-radius, var(--a2ui-border-radius))',
      padding: 'var(--a2ui-datetimeinput-padding, var(--a2ui-spacing-s))',
      boxSizing: 'border-box',
    };
    return h(
      'div',
      {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--a2ui-spacing-xs, 0.25rem)',
        },
      },
      [
        label
          ? h(
              'label',
              {
                for: uniqueId,
                style: {
                  fontSize:
                    'var(--a2ui-datetimeinput-label-font-size, var(--a2ui-label-font-size, var(--a2ui-font-size-s)))',
                  fontWeight:
                    'var(--a2ui-datetimeinput-label-font-weight, var(--a2ui-label-font-weight, bold))',
                },
              },
              label,
            )
          : null,
        h('input', {
          id: uniqueId,
          class: 'a2ui-date-time-input',
          type,
          style,
          value: normalizedValue,
          onInput: onChange,
          min: typeof props.min === 'string' ? props.min : undefined,
          max: typeof props.max === 'string' ? props.max : undefined,
        }),
      ],
    );
  };
});

const basicComponents = [
  Text,
  Image,
  Icon,
  Video,
  AudioPlayer,
  Row,
  Column,
  List,
  Card,
  Tabs,
  Divider,
  Modal,
  Button,
  TextField,
  CheckBox,
  ChoicePicker,
  Slider,
  DateTimeInput,
];

export const basicCatalog = new Catalog<VueComponentImplementation>(
  'https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json',
  '0.9',
  basicComponents,
  BASIC_FUNCTIONS,
  BasicCatalogThemeSchema,
);
