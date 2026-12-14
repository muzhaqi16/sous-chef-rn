#!/bin/sh
set -e

export HOMEBREW_NO_INSTALL_CLEANUP=TRUE

# Install Node 24 LTS
brew install node@24
brew link node@24 --force

# Install CocoaPods
brew install cocoapods

# Install JS dependencies
cd /Volumes/workspace/repository
npm install

# Generate GraphQL types (*.generated.ts are gitignored). Xcode Cloud sets CI,
# so codegen:schema takes the installed @muzhaqi16/api-schema.
npm run codegen

# Install iOS pod dependencies
cd ios
pod install