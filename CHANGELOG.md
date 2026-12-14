# Changelog

All notable changes to `ricardosnery/nloading` are documented here.

## 0.1.3 - 2026-12-14

- Show the overlay during same-origin native form submissions in the current tab.
- Ignore cancelled submissions, dialog forms and submissions targeting other windows or frames.

## 0.1.2 - 2026-12-14

- Show the overlay while Livewire loads the destination, including programmatic navigation.
- Skip cancelled visits and same-page links. Release the overlay on failed navigation.
- Track Livewire 4 messages through completion, including failed and cancelled requests.

## 0.1.1

- Support Laravel 13.

## 0.1.0

- Add a configurable loading overlay for Filament v5 panels.
- Support Filament page navigation and selected Livewire requests.
- Add configuration for positions, logo, spinner, message, delay, color, and opacity.
- Allow configuration through `NLOADING_` environment variables.
- Publish package configuration and Blade views.
- License the package under MIT.
