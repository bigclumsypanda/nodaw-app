# NoDAW game export importer (Godot 4.x template).
#
# Copy the export folder into the project (the default path below is
# res://audio/nodaw/), adjust MANIFEST when needed, and run this from the
# editor (File -> Run). It applies the manifest's loop points to Godot's own
# import properties and reimports the files:
#   - WAV: edit/loop_mode = 1 (forward), edit/loop_begin = 0,
#     edit/loop_end = period frames
#   - Ogg: loop = true, loop_offset = 0
@tool
extends EditorScript

const MANIFEST := "res://audio/nodaw/manifest.json"
const SAMPLE_RATE := 48000


func _run() -> void:
	var manifest := _read_manifest()
	if manifest.is_empty():
		return

	var base := MANIFEST.get_base_dir()
	var period_frames := int(manifest["loop"]["periodFrames"])
	var reimport: Array = []

	for relative in manifest["files"]:
		var path := base.path_join(str(relative))
		var import_path := path + ".import"

		if not FileAccess.file_exists(import_path):
			push_warning("NoDAW: no .import for %s; import the file once, then re-run" % path)
			continue

		var config := ConfigFile.new()
		if config.load(import_path) != OK:
			push_warning("NoDAW: cannot read %s" % import_path)
			continue

		if path.get_extension().to_lower() == "ogg":
			config.set_value("params", "loop", true)
			config.set_value("params", "loop_offset", 0.0)
		else:
			config.set_value("params", "edit/loop_mode", 1)
			config.set_value("params", "edit/loop_begin", 0)
			config.set_value("params", "edit/loop_end", period_frames)

		if config.save(import_path) == OK:
			reimport.append(path)

	if not reimport.is_empty():
		EditorInterface.get_resource_filesystem().reimport_files(reimport)

	print("NoDAW: loop settings applied to %d file(s); %.3f s per loop" % [reimport.size(), float(period_frames) / SAMPLE_RATE])


func _read_manifest() -> Dictionary:
	if not FileAccess.file_exists(MANIFEST):
		push_error("NoDAW: manifest not found at %s" % MANIFEST)
		return {}

	var parsed = JSON.parse_string(FileAccess.get_file_as_string(MANIFEST))
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("NoDAW: manifest.json is not a JSON object")
		return {}

	return parsed
