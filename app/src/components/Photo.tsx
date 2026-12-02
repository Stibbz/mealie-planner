import { useState } from 'react';
import { imageUrl } from '../lib/mealie';
import type { Recipe } from '../lib/model';
import { useApp } from '../state';
import { Icon } from './Icon';

export function Photo({ r, size, height, radius = 12, label = false }: { r: Recipe; size: 'min-original' | 'original'; height: number | string; radius?: number; label?: boolean }) {
  const { imageBase } = useApp();
  const [failed, setFailed] = useState(false);
  const show = r.image && !failed;
  return (
    <div className="photo" style={{ height, borderRadius: radius }}>
      {show ? (
        <img src={imageUrl(imageBase, r.id, size)} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <div className="photo-none">
          <span aria-hidden="true" className="photo-initial" style={{ fontSize: label ? 72 : 26 }}>
            {r.t.charAt(0)}
          </span>
          {label && (
            <span className="photo-label">
              <Icon name="noPhoto" size={14} />
              Geen foto in Mealie
            </span>
          )}
        </div>
      )}
    </div>
  );
}
