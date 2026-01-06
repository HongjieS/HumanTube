"""
Merge the original whitelist with newly fetched channels.
Creates a combined, deduplicated whitelist.
"""

import csv
import os

ORIGINAL_FILE = "youtube_whitelist_500.txt"
EXPANDED_FILE = "youtube_whitelist_expanded.csv"
OUTPUT_FILE = "youtube_whitelist_merged.csv"

def load_channels(filename):
    """Load channels from a CSV file."""
    channels = {}
    if os.path.exists(filename):
        with open(filename, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for row in reader:
                channel_id = row.get('Channel ID', '').strip()
                if channel_id:
                    channels[channel_id] = {
                        'name': row.get('Channel Name', '').strip(),
                        'handle': row.get('Channel Handle', '').strip(),
                        'channel_id': channel_id,
                        'url': row.get('Channel URL', '').strip(),
                        'category': row.get('Category', '').strip()
                    }
    return channels

def main():
    print("Loading original whitelist...")
    original = load_channels(ORIGINAL_FILE)
    print(f"  Loaded {len(original)} channels from original list")
    
    print("Loading expanded whitelist...")
    expanded = load_channels(EXPANDED_FILE)
    print(f"  Loaded {len(expanded)} channels from expanded list")
    
    # Merge - original takes priority for any duplicates
    merged = {**expanded, **original}
    print(f"\nTotal unique channels after merge: {len(merged)}")
    
    # Sort by category, then name
    sorted_channels = sorted(merged.values(), key=lambda x: (x['category'], x['name']))
    
    # Export
    with open(OUTPUT_FILE, 'w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerow(['Channel Name', 'Channel Handle', 'Channel ID', 'Channel URL', 'Category'])
        for ch in sorted_channels:
            writer.writerow([ch['name'], ch['handle'], ch['channel_id'], ch['url'], ch['category']])
    
    print(f"\nMerged whitelist saved to: {OUTPUT_FILE}")
    
    # Show category breakdown
    categories = {}
    for ch in merged.values():
        cat = ch['category'] or 'Uncategorized'
        categories[cat] = categories.get(cat, 0) + 1
    
    print("\nCategory breakdown:")
    for cat, count in sorted(categories.items(), key=lambda x: -x[1]):
        print(f"  {cat}: {count}")

if __name__ == "__main__":
    main()
