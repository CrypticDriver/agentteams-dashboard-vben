import type {
  ComponentApi,
  ComponentNode,
  SurfaceModel,
} from '@a2ui/web_core/v0_9';

import type {
  Component,
  FunctionalComponent,
  InjectionKey,
  PropType,
  Ref,
  VNodeChild,
} from 'vue';

import {
  computed,
  defineComponent,
  h,
  inject,
  markRaw,
  provide,
  shallowRef,
  toRaw,
  watch,
  watchPostEffect,
} from 'vue';

import {
  ComponentContext,
  effect,
  getValue,
  isComponentNode,
  isWritable,
  NodeResolver,
  peekValue,
  ResolvedBinding,
} from '@a2ui/web_core/v0_9';

export interface VueComponentImplementation extends ComponentApi {
  view: Component;
}

export type BuildChild = (id: string, basePath?: string) => VNodeChild;

export interface CatalogRenderProps {
  buildChild: BuildChild;
  context: ComponentContext;
  props: Record<string, unknown>;
}

export const catalogRenderProps = {
  props: {
    type: Object as PropType<Record<string, unknown>>,
    required: true,
  },
  buildChild: { type: Function as PropType<BuildChild>, required: true },
  context: { type: Object as PropType<ComponentContext>, required: true },
} as const;

type Surface = SurfaceModel<VueComponentImplementation>;
type NodeBuildChild = (
  child: ComponentNode | string,
  basePath?: string,
) => VNodeChild;
type ChildIndex = Map<string, Map<string, ComponentNode>>;

const SURFACE_KEY: InjectionKey<Ref<Surface>> = Symbol('a2ui-surface');

const LoadingPlaceholder: FunctionalComponent<{ componentId: string }> = (
  props,
) =>
  h(
    'div',
    { style: { color: 'gray', padding: '4px' } },
    `[Loading ${props.componentId}...]`,
  );
LoadingPlaceholder.props = ['componentId'];

const reportedUnresolved = new WeakMap<Surface, Set<string>>();

const UnresolvedChildReference = defineComponent({
  name: 'UnresolvedChildReference',
  props: {
    surface: { type: Object as PropType<Surface>, default: undefined },
    id: { type: String, required: true },
    requestedPath: { type: String, required: true },
    detail: { type: String, required: true },
  },
  setup(props) {
    const message = computed(
      () =>
        `Unresolved child reference '${props.id}' at '${props.requestedPath}': ${props.detail}`,
    );
    watchPostEffect(() => {
      const { surface, id, requestedPath } = props;
      const text = message.value;
      if (!surface) {
        return;
      }
      let seen = reportedUnresolved.get(surface);
      if (!seen) {
        seen = new Set();
        reportedUnresolved.set(surface, seen);
      }
      const key = JSON.stringify([id, requestedPath]);
      if (!seen.has(key)) {
        seen.add(key);
        void surface.dispatchError({
          code: 'UNRESOLVED_CHILD_REFERENCE',
          message: text,
        });
      }
    });
    return () => h('div', { style: { color: 'red' } }, message.value);
  },
});

function registerChild(index: ChildIndex, child: ComponentNode): string {
  let byPath = index.get(child.instanceId);
  if (!byPath) {
    byPath = new Map();
    index.set(child.instanceId, byPath);
  }
  byPath.set(child.dataPath, child);
  return child.instanceId;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function toViewValue(
  parent: ComponentNode,
  value: unknown,
  index: ChildIndex,
): unknown {
  if (isComponentNode(value)) {
    const token = registerChild(index, value);
    if (value.dataPath !== parent.dataPath) {
      return { id: token, basePath: value.dataPath };
    }
    return token;
  }
  if (value instanceof ResolvedBinding) {
    return toViewValue(parent, value.value, index);
  }
  if (Array.isArray(value)) {
    return value.map((item) => toViewValue(parent, item, index));
  }
  if (isPlainObject(value)) {
    return toViewProps(parent, value, index);
  }
  return value;
}

function toViewProps(
  parent: ComponentNode,
  props: Record<string, unknown>,
  index: ChildIndex,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(props)) {
    if (inner instanceof ResolvedBinding) {
      result[key] = toViewValue(parent, inner.value, index);
      result[`set${key.charAt(0).toUpperCase()}${key.slice(1)}`] = isWritable(
        inner,
      )
        ? inner.set
        : () => {};
    } else {
      result[key] = toViewValue(parent, inner, index);
    }
  }
  return result;
}

function useNodeView(props: {
  buildChild: NodeBuildChild;
  node: ComponentNode;
}) {
  const surface = inject(SURFACE_KEY, undefined);
  if (!surface) {
    throw new Error('A2UI component views render only inside A2uiSurface.');
  }

  const resolved = shallowRef(peekValue(props.node.props));
  watch(
    () => props.node,
    (node, _previous, onCleanup) => {
      onCleanup(
        effect(() => {
          resolved.value = getValue(node.props);
        }),
      );
    },
    { immediate: true },
  );

  const view = computed(() => {
    const childIndex: ChildIndex = new Map();
    return {
      viewProps: toViewProps(props.node, resolved.value, childIndex),
      childIndex,
    };
  });
  const viewProps = computed(() => view.value.viewProps);

  const context = computed(() =>
    surface.value.componentsModel.get(props.node.componentId)
      ? new ComponentContext(
          surface.value,
          props.node.componentId,
          props.node.dataPath,
        )
      : undefined,
  );

  const viewBuildChild: BuildChild = (id, basePath) => {
    const requested = basePath ?? props.node.dataPath;
    const byPath = view.value.childIndex.get(id);
    const childNode = byPath?.get(requested);
    if (childNode) {
      return props.buildChild(childNode, basePath);
    }
    const elsewhere = byPath ? [...byPath.keys()] : [];
    if (elsewhere.length > 0) {
      return h(UnresolvedChildReference, {
        key: JSON.stringify([id, requested]),
        surface: surface.value,
        id,
        requestedPath: requested,
        detail: `instances exist at ${elsewhere.join(', ')}. Instances are created only at the data paths the payload implies; buildChild selects among them.`,
      });
    }
    return props.buildChild(id, basePath);
  };

  return { viewProps, context, viewBuildChild };
}

const NodeView: Component = defineComponent({
  name: 'NodeView',
  props: {
    surface: { type: Object as PropType<Surface>, required: true },
    node: { type: Object as PropType<ComponentNode>, required: true },
  },
  setup(props) {
    const buildChild: NodeBuildChild = (child, basePath) => {
      if (isComponentNode(child)) {
        return h(NodeView, {
          key: child.instanceId,
          surface: props.surface,
          node: child,
        });
      }
      const requested = basePath ?? props.node.dataPath;
      const detail = props.surface.componentsModel.get(child)
        ? 'the component exists, but the catalog schema does not mark the referencing property as a component id. Use componentId() or childList() from @a2ui/web_core.'
        : 'no component with this id exists on the surface.';
      return h(UnresolvedChildReference, {
        key: JSON.stringify([child, requested]),
        surface: props.surface,
        id: child,
        requestedPath: requested,
        detail,
      });
    };

    return () => {
      const { node } = props;
      if (node.state === 'unknown-type') {
        return h(
          'div',
          { style: { color: 'red' } },
          `Unknown component type: ${node.type}`,
        );
      }
      if (node.isPlaceholder) {
        return h(LoadingPlaceholder, { componentId: node.componentId });
      }
      const impl = node.impl as undefined | VueComponentImplementation;
      if (!impl) {
        return null;
      }
      return h(impl.view, { node, buildChild });
    };
  },
});

export const A2uiSurface = defineComponent({
  name: 'A2uiSurface',
  props: {
    surface: { type: Object as PropType<Surface>, required: true },
  },
  setup(props) {
    const surface = computed(() => toRaw(props.surface));
    provide(SURFACE_KEY, surface);

    const root = shallowRef<ComponentNode | undefined>();
    watch(
      surface,
      (surface, _previous, onCleanup) => {
        const resolver = new NodeResolver(surface, surface.defaultCatalog);
        const stopEffect = effect(() => {
          root.value = getValue(resolver.rootNode);
        });
        onCleanup(() => {
          stopEffect();
          resolver.dispose();
        });
      },
      { immediate: true },
    );

    return () => {
      if (!root.value) {
        return h(LoadingPlaceholder, { componentId: 'root' });
      }
      return h(NodeView, { surface: surface.value, node: root.value });
    };
  },
});

export function createComponentImplementation(
  api: ComponentApi,
  RenderComponent: Component,
): VueComponentImplementation {
  const view = defineComponent({
    name: `${api.name}.view`,
    props: {
      node: { type: Object as PropType<ComponentNode>, required: true },
      buildChild: {
        type: Function as PropType<NodeBuildChild>,
        required: true,
      },
    },
    setup(props) {
      const { viewProps, context, viewBuildChild } = useNodeView(props);
      return () => {
        if (!context.value) {
          return h(LoadingPlaceholder, {
            componentId: props.node.componentId,
          });
        }
        return h(RenderComponent, {
          props: viewProps.value,
          buildChild: viewBuildChild,
          context: context.value,
        });
      };
    },
  });
  return {
    name: api.name,
    schema: api.schema,
    view: markRaw(view),
  };
}
