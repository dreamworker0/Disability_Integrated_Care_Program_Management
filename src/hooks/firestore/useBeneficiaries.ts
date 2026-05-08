import { useState, useEffect } from 'react';
import { getBeneficiaries } from '../../lib/firestore/beneficiaries';
import type { Beneficiary } from '../../types/beneficiary';

export function useBeneficiaries(orgId: string | undefined) {
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function fetchBeneficiaries() {
      if (!orgId) {
        if (isMounted) {
          setBeneficiaries([]);
          setLoading(false);
        }
        return;
      }
      try {
        setLoading(true);
        const data = await getBeneficiaries(orgId);
        if (isMounted) {
          setBeneficiaries(data);
          setError(null);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err : new Error('Failed to fetch beneficiaries'));
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    fetchBeneficiaries();

    return () => {
      isMounted = false;
    };
  }, [orgId]);

  return { beneficiaries, setBeneficiaries, loading, error };
}
