# Prime Health's rules between agents, for Open Policy Agent: who may call
# whom (both sides must agree), authority limits on the arguments, and
# sensitive skills that untrusted work can't drive without a person.
# The agent services ask it before every call (meshlib).
package mesh

import rego.v1

registry := data.mesh.agents

skill := registry[input.callee].skills[input.skill]

granted if {
	input.caller in skill.callers
	sprintf("%s.%s", [input.callee, input.skill]) in registry[input.caller].can_call
}

# Authority limits, on the actual arguments. A skill with approvers and no
# rule here needs a person every time.
limits := {
	"record_authorization": "criteria_met == true",
	"pay_claim": "amount <= 5000",
	"create_purchase_order": "amount <= 250000",
	"file_regulatory_report": "false",
	"release_records": "false",
	"record_proposal": "false",
}

within_limit if not limits[input.skill]

within_limit if {
	input.skill == "record_authorization"
	input.args.criteria_met == true
}

within_limit if {
	input.skill == "pay_claim"
	input.args.amount <= 5000
}

within_limit if {
	input.skill == "create_purchase_order"
	input.args.amount <= 250000
}

tainted_sensitive if {
	skill.sensitive
	count(input.untrusted) > 0
}

decision := {"allow": false, "code": "not_granted", "why": sprintf("%s may not call %s.%s", [input.caller, input.callee, input.skill])} if {
	not granted
} else := {"allow": false, "approval": true, "roles": skill.approvers, "why": sprintf("above the limit (%s)", [limits[input.skill]])} if {
	not within_limit
} else := {"allow": false, "approval": true, "roles": skill.approvers, "why": sprintf("influenced by untrusted input (%s)", [concat("; ", input.untrusted)])} if {
	tainted_sensitive
} else := {"allow": true}

# Events: the owning agent publishes; its subscribers list who may read.
may_subscribe if input.subscriber in registry[input.owner].topics[input.topic].subscribers
