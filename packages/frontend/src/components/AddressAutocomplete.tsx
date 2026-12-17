import { ActionIcon, Autocomplete, Tooltip } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import type { GeocodeSuggestion, Language, NamedPlace } from '@when-should-i-travel/shared';
import { Crosshair, MapPin } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ApiClient } from '../services/api.js';

interface AddressAutocompleteProps {
  label: string;
  placeholder: string;
  value: NamedPlace | null;
  language: Language;
  api: ApiClient;
  allowCurrentLocation?: boolean;
  currentLocationLabel?: string;
  onSelect: (place: NamedPlace) => void;
}

export function AddressAutocomplete({
  label,
  placeholder,
  value,
  language,
  api,
  allowCurrentLocation = false,
  currentLocationLabel,
  onSelect,
}: AddressAutocompleteProps) {
  const [inputText, setInputText] = useState(value?.label ?? '');
  const [debounced] = useDebouncedValue(inputText, 220);
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    setInputText(value?.label ?? '');
  }, [value?.label]);

  useEffect(() => {
    let active = true;
    api
      .autocomplete(debounced, language)
      .then((results) => {
        if (active) setSuggestions(results);
      })
      .catch(() => {
        if (active) setSuggestions([]);
      });
    return () => {
      active = false;
    };
  }, [api, debounced, language]);

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const place = await api.reverseGeocode(
            { lat: position.coords.latitude, lon: position.coords.longitude },
            language,
          );
          if (place) {
            onSelect({
              label: place.label,
              lat: place.coordinates.lat,
              lon: place.coordinates.lon,
            });
          }
        } finally {
          setLocating(false);
        }
      },
      () => setLocating(false),
      { enableHighAccuracy: false, timeout: 6000 },
    );
  };

  const uniqueLabels = [...new Set(suggestions.map((s) => s.label))];

  return (
    <Autocomplete
      label={label}
      placeholder={placeholder}
      value={inputText}
      onChange={setInputText}
      data={uniqueLabels}
      limit={6}
      leftSection={<MapPin size={16} />}
      rightSection={
        allowCurrentLocation ? (
          <Tooltip label={currentLocationLabel ?? 'Current location'}>
            <ActionIcon
              variant="subtle"
              loading={locating}
              onClick={handleUseCurrentLocation}
              aria-label={currentLocationLabel ?? 'Use current location'}
            >
              <Crosshair size={16} />
            </ActionIcon>
          </Tooltip>
        ) : undefined
      }
      onOptionSubmit={(selectedLabel) => {
        const match = suggestions.find((item) => item.label === selectedLabel);
        if (match) {
          onSelect({
            label: match.label,
            lat: match.coordinates.lat,
            lon: match.coordinates.lon,
          });
        }
      }}
    />
  );
}
