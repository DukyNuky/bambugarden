import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, type Collection } from './api';

export const DRAG_MODEL_MIME = 'application/x-bambugarden-model';

export type DraggedModel = {
  id: number;
  title: string;
  fromCollectionId: number | null;
};

type CollectionsContextValue = {
  collections: Collection[];
  revision: number;
  reload: () => Promise<void>;
  createCollection: (name: string) => Promise<Collection>;
  renameCollection: (id: number, name: string) => Promise<void>;
  deleteCollection: (id: number) => Promise<void>;
  assignModel: (
    collectionId: number,
    modelId: number,
    fromCollectionId?: number | null,
  ) => Promise<{ moved: boolean }>;
  removeModel: (collectionId: number, modelId: number) => Promise<void>;
};

const CollectionsContext = createContext<CollectionsContextValue | null>(null);

export function CollectionsProvider({ children }: { children: React.ReactNode }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [revision, setRevision] = useState(0);

  const reload = useCallback(async () => {
    const data = await api.get<{ collections: Collection[] }>('/api/collections');
    setCollections(data.collections);
  }, []);

  useEffect(() => {
    reload().catch(() => {});
  }, [reload]);

  const createCollection = useCallback(async (name: string) => {
    const { collection } = await api.post<{ collection: Collection }>('/api/collections', { name });
    await reload();
    return collection;
  }, [reload]);

  const renameCollection = useCallback(async (id: number, name: string) => {
    await api.patch(`/api/collections/${id}`, { name });
    await reload();
  }, [reload]);

  const deleteCollection = useCallback(async (id: number) => {
    await api.del(`/api/collections/${id}`);
    await reload();
    setRevision((r) => r + 1);
  }, [reload]);

  const assignModel = useCallback(
    async (collectionId: number, modelId: number, fromCollectionId?: number | null) => {
      const res = await api.post<{ ok: boolean; moved: boolean }>(`/api/collections/${collectionId}/models`, {
        modelId,
        fromCollectionId: fromCollectionId ?? null,
      });
      await reload();
      setRevision((r) => r + 1);
      return { moved: res.moved };
    },
    [reload],
  );

  const removeModel = useCallback(
    async (collectionId: number, modelId: number) => {
      await api.del(`/api/collections/${collectionId}/models/${modelId}`);
      await reload();
      setRevision((r) => r + 1);
    },
    [reload],
  );

  return (
    <CollectionsContext.Provider
      value={{
        collections,
        revision,
        reload,
        createCollection,
        renameCollection,
        deleteCollection,
        assignModel,
        removeModel,
      }}
    >
      {children}
    </CollectionsContext.Provider>
  );
}

export function useCollections(): CollectionsContextValue {
  const ctx = useContext(CollectionsContext);
  if (!ctx) throw new Error('useCollections muss innerhalb von CollectionsProvider genutzt werden');
  return ctx;
}
