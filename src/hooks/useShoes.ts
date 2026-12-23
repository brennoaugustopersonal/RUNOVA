import { useCallback, useState } from 'react';
import {
  deleteShoe as deleteShoeFromStorage,
  getStoredShoes,
  saveShoe as saveShoeToStorage,
  updateShoe as updateShoeInStorage,
} from '../services/storageService';
import type { ShoeRecord } from '../types/domain';

export function useShoes() {
  const [shoes, setShoes] = useState<ShoeRecord[]>(() => getStoredShoes());

  const addShoe = useCallback(
    (input: { name: string; brand?: string; maxKm?: number; initialKm?: number }) => {
      const next = saveShoeToStorage(input);
      setShoes(next);
      return next;
    },
    []
  );

  const updateShoe = useCallback((shoeId: string, patch: Partial<ShoeRecord>) => {
    const next = updateShoeInStorage(shoeId, patch);
    setShoes(next);
    return next;
  }, []);

  const removeShoe = useCallback((shoeId: string) => {
    const next = deleteShoeFromStorage(shoeId);
    setShoes(next);
    return next;
  }, []);

  return { shoes, addShoe, updateShoe, removeShoe };
}
