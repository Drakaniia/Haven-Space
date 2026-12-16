import { Link } from '@tanstack/react-router';
import type { SimilarProperty } from '@haven-space/contracts/auth';
import { Icon } from '../../../shared/ui/Icon';
import { formatPrice } from './detail-helpers';
import { PLACEHOLDER_IMAGE } from './RoomDetailParts';

export function RoomDetailSimilar({ similar }: { similar: SimilarProperty[] }) {
  return similar.length > 0 ? (
    <section className="mt-16 border-t border-border pt-10" aria-labelledby="similar-heading">
      <h2 id="similar-heading" className="display-md text-ink">
        Similar places nearby
      </h2>
      <ul className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {similar.map(property => (
          <li
            key={property.id}
            className="press-card group relative overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-card"
          >
            <div className="aspect-[4/3] w-full overflow-hidden bg-subtle">
              <img
                src={property.coverImage || PLACEHOLDER_IMAGE}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.03]"
                onError={e => {
                  e.currentTarget.src = PLACEHOLDER_IMAGE;
                }}
              />
            </div>
            <div className="p-4">
              <h3 className="font-display text-lg font-medium leading-snug text-ink">
                <Link
                  to="/rooms/$id"
                  params={{ id: String(property.id) }}
                  className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-2xl focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-primary"
                >
                  {property.title}
                </Link>
              </h3>
              <p className="mt-1 flex items-center gap-1 text-sm text-gray-ink">
                <Icon name="location" size={14} className="shrink-0 text-primary" />
                <span className="truncate">
                  {property.city || property.address || 'Location on request'}
                </span>
              </p>
              <div className="mt-3 flex items-center justify-between text-sm">
                <span className="tabular text-gray-ink">
                  {property.rating > 0 ? (
                    <>
                      <span aria-hidden="true" className="text-ink">
                        ★
                      </span>{' '}
                      <span className="font-semibold text-ink">{property.rating.toFixed(1)}</span>
                      {property.reviewCount > 0 ? ` (${property.reviewCount})` : ''}
                    </>
                  ) : (
                    'No reviews yet'
                  )}
                </span>
                <span className="tabular font-semibold text-ink">
                  {formatPrice(property.price)}
                  <span className="font-normal text-gray-ink"> / mo</span>
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  ) : null;
}
